/**
 * test-webhook.js — Test ANY webhook URL passed as argument
 * Usage:
 *   node test-webhook.js                  ← uses .env TEAMS_WEBHOOK_URL
 *   node test-webhook.js <your-url-here>  ← tests a specific URL
 */

'use strict';

require('dotenv').config();
const axios = require('axios');

const WEBHOOK_URL = process.argv[2] || process.env.TEAMS_WEBHOOK_URL;

(async () => {
    if (!WEBHOOK_URL) {
        console.error('❌ No webhook URL. Set TEAMS_WEBHOOK_URL in .env or pass as argument.');
        process.exit(1);
    }

    console.log('🔗 Testing URL:', WEBHOOK_URL.slice(0, 80) + '...\n');

    // Determine if this is a direct Teams Incoming Webhook or Power Automate
    const isDirectTeams = WEBHOOK_URL.includes('office.com') ||
        WEBHOOK_URL.includes('webhook.office') ||
        WEBHOOK_URL.includes('outlook.com');
    const isPowerAutomate = WEBHOOK_URL.includes('powerautomate') ||
        WEBHOOK_URL.includes('powerplatform');

    console.log(`📋 URL Type: ${isDirectTeams ? '✅ Direct Teams Incoming Webhook' : isPowerAutomate ? '⚠️  Power Automate HTTP Trigger' : '❓ Unknown'}`);

    if (isPowerAutomate) {
        console.log('');
        console.log('⚠️  WARNING: This is a Power Automate URL.');
        console.log('   It will return 202 even if Teams never gets the message.');
        console.log('   The actual Teams delivery depends on the PA flow configuration.');
        console.log('   Recommended: Use a direct Teams Incoming Webhook instead.\n');
    }

    let payload;

    if (isDirectTeams) {
        // Direct Teams Incoming Webhook format (MessageCard)
        payload = {
            '@type': 'MessageCard',
            '@context': 'https://schema.org/extensions',
            themeColor: 'FF6600',
            summary: 'ICE Exchange Notice Alert',
            sections: [{
                activityTitle: '🔔 **New ICE Exchange Notice**',
                activitySubtitle: new Date().toUTCString(),
                activityText: '📌 **Test**: This is a test from the ICE Notices Monitor.\n\n📅 **Date**: ' + new Date().toDateString() + '\n\n🏷️ **Category**: Test',
                facts: [
                    { name: 'Status', value: '✅ Direct webhook is working!' },
                    { name: 'Source', value: 'ICE Futures U.S. Notices Monitor' },
                ],
                markdown: true,
            }],
            potentialAction: [{
                '@type': 'OpenUri',
                name: 'View ICE Notices',
                targets: [{ os: 'default', uri: 'https://www.theice.com/futures-us/notices' }]
            }]
        };
    } else {
        // Power Automate — kitchen sink
        payload = {
            text: '🔔 ICE Notices Monitor — Test Message',
            message: '🔔 ICE Notices Monitor — Test Message',
            title: 'ICE Exchange Notice - TEST',
            body: '🔔 ICE Notices Monitor — Test Message sent at ' + new Date().toISOString(),
        };
    }

    console.log('📦 Payload:', JSON.stringify(payload, null, 2));

    try {
        const res = await axios.post(WEBHOOK_URL, payload, {
            headers: { 'Content-Type': 'application/json' },
            timeout: 20_000,
            validateStatus: () => true,
        });

        console.log(`\n📬 HTTP Status : ${res.status} ${res.statusText}`);
        console.log(`📬 Body        : "${res.data}"`);
        if (res.headers['x-ms-workflow-run-id']) {
            console.log(`📬 PA Run ID   : ${res.headers['x-ms-workflow-run-id']}`);
        }

        if (res.status === 200 && isDirectTeams) {
            console.log('\n✅ SUCCESS! The direct Teams webhook worked!');
            console.log('   Check your Teams channel — message should appear now.');
        } else if (res.status === 202 && isPowerAutomate) {
            console.log('\n⚠️  PA flow triggered (202). But Teams delivery depends on PA flow config.');
            console.log('   Check Power Automate run history to see if flow succeeded.');
        } else {
            console.log(`\n❓ Got status ${res.status}. Check above for details.`);
        }
    } catch (err) {
        console.error(`\n❌ Request failed: ${err.message}`);
    }
})();
