/**
 * notifier.js — Microsoft Teams notification sender
 *
 * Supports TWO webhook types — auto-detected from the URL:
 *
 *  1. ✅ Direct Teams Incoming Webhook  (office.com / webhook.office.com)
 *     → Sends a rich MessageCard directly to Teams. Instant delivery.
 *     → Get this from: Teams channel → ⋯ → Connectors → Incoming Webhook
 *
 *  2. ⚠️  Power Automate HTTP Trigger   (powerautomate.com)
 *     → Triggers a PA flow. Delivery depends on the PA flow configuration.
 *     → If messages aren't appearing, switch to a Direct Teams Incoming Webhook.
 */

'use strict';

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const axios = require('axios');
const logger = require('./logger');

const TEAMS_WEBHOOK_URL = process.env.TEAMS_WEBHOOK_URL;

// ─── URL type detection ───────────────────────────────────────────────────────

function isDirectTeamsWebhook(url = '') {
    return (
        url.includes('webhook.office.com') ||
        url.includes('office.com/webhookb2') ||
        url.includes('outlook.office.com')
    );
}

function isPowerAutomateWebhook(url = '') {
    return url.includes('powerautomate') || url.includes('powerplatform');
}

// ─── Payload builders ─────────────────────────────────────────────────────────

/**
 * Build a rich Teams MessageCard for direct Incoming Webhook.
 * Renders as a proper card inside Teams with sections and buttons.
 */
function buildDirectTeamsPayload(notice) {
    const { title, date, category, url } = notice;
    const detectedAt = new Date().toUTCString();

    const facts = [];
    if (date) facts.push({ name: '📅 Date', value: date });
    if (category) facts.push({ name: '🏷️ Category', value: category });
    facts.push({ name: '🕐 Detected', value: detectedAt });

    const card = {
        '@type': 'MessageCard',
        '@context': 'https://schema.org/extensions',
        themeColor: 'FF6600',         // ICE orange
        summary: title,
        sections: [{
            activityTitle: `🔔 **New ICE Exchange Notice**`,
            activitySubtitle: date || detectedAt,
            activityText: `📌 **${title}**`,
            facts,
            markdown: true,
        }],
    };

    // Add "View Notice" button if we have a URL
    if (url) {
        card.potentialAction = [{
            '@type': 'OpenUri',
            name: '📄 View Notice',
            targets: [{ os: 'default', uri: url }],
        }];
    }

    return card;
}

/**
 * Build payload for the Teams webhook PA flow.
 *
 * The flow uses "When a Teams webhook request is received" trigger which
 * expects a Teams message envelope with an Adaptive Card in attachments[].
 *
 * Flow logic (from screenshot):
 *   → Initialize variable (Attachments) = triggerBody()?['attachments']
 *   → Condition: Attachments is null?
 *     True  → Post card (fails if no valid card)   ← OLD broken path
 *     False → 1 Action (posts with attachment)     ← CORRECT path
 *
 * Fix: always include a proper Adaptive Card in attachments[]
 * so the condition evaluates False and the correct branch runs.
 */
function buildPowerAutomatePayload(notice) {
    const { title, date, category, url } = notice;
    const detectedAt = new Date().toUTCString();

    // Build Adaptive Card body items
    const bodyItems = [
        {
            type: 'TextBlock',
            text: '🔔 New ICE Exchange Notice',
            weight: 'Bolder',
            size: 'Large',
            color: 'Warning',
            wrap: true,
        },
        {
            type: 'TextBlock',
            text: `📌 **${title}**`,
            wrap: true,
            weight: 'Bolder',
        },
    ];

    if (date) {
        bodyItems.push({ type: 'TextBlock', text: `📅 **Date:** ${date}`, wrap: true });
    }
    if (category) {
        bodyItems.push({ type: 'TextBlock', text: `🏷️ **Category:** ${category}`, wrap: true });
    }
    bodyItems.push({ type: 'TextBlock', text: `🕐 **Detected:** ${detectedAt}`, wrap: true, isSubtle: true });

    // Actions (buttons)
    const actions = url
        ? [{ type: 'Action.OpenUrl', title: '📄 View Notice', url }]
        : [];

    // Full Teams message envelope with Adaptive Card
    return {
        type: 'message',
        text: title,   // fallback plain text
        attachments: [
            {
                contentType: 'application/vnd.microsoft.card.adaptive',
                contentUrl: null,
                content: {
                    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
                    type: 'AdaptiveCard',
                    version: '1.4',
                    body: bodyItems,
                    actions,
                    msteams: { width: 'Full' },
                },
            },
        ],
    };
}

// ─── Main sender ──────────────────────────────────────────────────────────────

async function sendTeamsNotification(notice) {
    if (!TEAMS_WEBHOOK_URL) {
        const msg = 'TEAMS_WEBHOOK_URL is not set in .env';
        logger.error(`❌ ${msg}`);
        return { success: false, error: msg };
    }

    const isDirect = isDirectTeamsWebhook(TEAMS_WEBHOOK_URL);
    const isPA = isPowerAutomateWebhook(TEAMS_WEBHOOK_URL);

    const webhookType = isDirect ? 'Direct Teams Webhook' : isPA ? 'Power Automate' : 'Unknown';
    logger.info(`📤 Sending Teams alert [${webhookType}] for: "${notice.title}"`);

    if (isPA && !isDirect) {
        logger.warn('⚠️  Using Power Automate webhook — message delivery depends on PA flow config.');
        logger.warn('   If messages aren\'t appearing in Teams, switch to a Direct Incoming Webhook.');
    }

    const payload = isDirect
        ? buildDirectTeamsPayload(notice)
        : buildPowerAutomatePayload(notice);

    try {
        const response = await axios.post(TEAMS_WEBHOOK_URL, payload, {
            headers: { 'Content-Type': 'application/json' },
            timeout: 15_000,
            validateStatus: () => true,
        });

        const status = response.status;
        const body = response.data;

        // Direct Teams webhooks return 200 + "1" on success
        // Power Automate returns 202 on trigger (NOT on Teams delivery success)
        const success = isDirect ? status === 200 : status === 202;

        if (success) {
            logger.info(`✅ Teams alert sent (HTTP ${status}) for: "${notice.title}"`);
        } else {
            logger.error(`❌ Teams alert failed (HTTP ${status}): ${JSON.stringify(body)}`);
            return { success: false, error: `HTTP ${status}: ${JSON.stringify(body)}` };
        }

        return { success: true };

    } catch (err) {
        const msg = err.message;
        logger.error(`❌ Teams alert error for "${notice.title}": ${msg}`);
        return { success: false, error: msg };
    }
}

/**
 * Send a startup ping so you know the monitor is alive.
 */
async function sendStartupPing() {
    if (!TEAMS_WEBHOOK_URL) return;

    const isDirect = isDirectTeamsWebhook(TEAMS_WEBHOOK_URL);
    const detectedAt = new Date().toUTCString();

    let payload;

    if (isDirect) {
        payload = {
            '@type': 'MessageCard',
            '@context': 'https://schema.org/extensions',
            themeColor: '00B050',
            summary: 'ICE Notices Monitor Started',
            sections: [{
                activityTitle: '✅ ICE Notices Monitor — Started',
                activitySubtitle: detectedAt,
                activityText: `The monitor is now **active** and watching for new ICE Exchange Notices.`,
                facts: [
                    { name: '⏱️ Schedule', value: process.env.CRON_SCHEDULE || '*/30 * * * *' },
                    { name: '🌐 Monitoring', value: process.env.ICE_NOTICES_URL },
                    { name: '🕐 Started at', value: detectedAt },
                ],
                markdown: true,
            }],
            potentialAction: [{
                '@type': 'OpenUri',
                name: '🌐 Open ICE Notices Page',
                targets: [{ os: 'default', uri: process.env.ICE_NOTICES_URL || 'https://www.theice.com/futures-us/notices' }],
            }],
        };
    } else {
        // PA flow with Teams webhook trigger — send Adaptive Card envelope
        payload = {
            type: 'message',
            text: '✅ ICE Notices Monitor Started',
            attachments: [{
                contentType: 'application/vnd.microsoft.card.adaptive',
                contentUrl: null,
                content: {
                    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
                    type: 'AdaptiveCard',
                    version: '1.4',
                    body: [
                        { type: 'TextBlock', text: '✅ ICE Notices Monitor — Started', weight: 'Bolder', size: 'Large', color: 'Good', wrap: true },
                        { type: 'TextBlock', text: 'The monitor is now **active** and watching for new ICE Exchange Notices.', wrap: true },
                        {
                            type: 'FactSet', facts: [
                                { title: '⏱️ Schedule', value: process.env.CRON_SCHEDULE || '*/30 * * * *' },
                                { title: '🌐 Monitoring', value: process.env.ICE_NOTICES_URL || 'https://www.theice.com/futures-us/notices' },
                                { title: '🕐 Started at', value: detectedAt },
                            ]
                        },
                    ],
                    actions: [{
                        type: 'Action.OpenUrl',
                        title: '🌐 Open ICE Notices Page',
                        url: process.env.ICE_NOTICES_URL || 'https://www.theice.com/futures-us/notices',
                    }],
                    msteams: { width: 'Full' },
                },
            }],
        };
    }

    try {
        const res = await axios.post(TEAMS_WEBHOOK_URL, payload, {
            headers: { 'Content-Type': 'application/json' },
            timeout: 15_000,
            validateStatus: () => true,
        });
        logger.info(`📣 Startup ping sent to Teams (HTTP ${res.status})`);
    } catch (err) {
        logger.warn(`⚠️  Startup ping failed (non-critical): ${err.message}`);
    }
}

// ─── Quick self-test ──────────────────────────────────────────────────────────

if (require.main === module) {
    (async () => {
        console.log('\n📤 Sending test notification to Teams...\n');

        const isDirect = isDirectTeamsWebhook(TEAMS_WEBHOOK_URL || '');
        const isPA = isPowerAutomateWebhook(TEAMS_WEBHOOK_URL || '');

        console.log(`Webhook type: ${isDirect ? '✅ Direct Teams Incoming Webhook' : isPA ? '⚠️ Power Automate' : '❓ Unknown'}`);
        if (isPA && !isDirect) {
            console.log('\n⚠️  WARNING: You are using a Power Automate webhook.');
            console.log('   Teams delivery depends on your PA flow being configured correctly.');
            console.log('   For guaranteed delivery, use a direct Teams Incoming Webhook URL.\n');
        }

        const result = await sendTeamsNotification({
            title: 'TEST — ICE Notices Monitor is Working',
            date: new Date().toDateString(),
            category: 'Test Notification',
            url: 'https://www.theice.com/futures-us/notices',
            noticeId: 'test-notice-001',
        });

        if (result.success) {
            console.log('\n✅ Alert sent successfully!');
            if (isDirect) console.log('   ✅ Message should appear in Teams NOW (direct webhook).');
            else console.log('   ⚠️  PA flow triggered — check Teams AND Power Automate run history.');
        } else {
            console.error(`\n❌ Failed: ${result.error}`);
        }
        process.exit(result.success ? 0 : 1);
    })();
}

module.exports = { sendTeamsNotification, sendStartupPing };
