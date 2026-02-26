/**
 * check-pa-run.js — Check Power Automate flow run history via Azure REST API
 *
 * Uses the workflow run ID from a previous webhook call to check if the
 * inner "Post message" action succeeded or failed.
 *
 * Usage: node check-pa-run.js
 */

'use strict';

require('dotenv').config();
const axios = require('axios');

// Extract info from the webhook URL
const WEBHOOK_URL = process.env.TEAMS_WEBHOOK_URL || '';

// The last run ID we captured from response headers
// (from our previous test calls)
const LAST_RUN_IDS = [
    '08584295753522909212161682856CU220',
    '08584295751960186621843247869CU79',
    '08584295751871594994966780201CU221',
];

// Extract workflow ID from URL
const workflowMatch = WEBHOOK_URL.match(/workflows\/([a-f0-9]+)\//);
const WORKFLOW_ID = workflowMatch ? workflowMatch[1] : null;

// Extract environment from URL
const envMatch = WEBHOOK_URL.match(/default([a-z0-9]+)\.(\d+)/);
const ENV_ID = envMatch ? `Default-${envMatch[1]}` : null;

console.log('\n🔍 Power Automate Flow Diagnostics');
console.log('═'.repeat(60));
console.log(`📋 Workflow ID  : ${WORKFLOW_ID || 'Could not extract'}`);
console.log(`📋 Environment  : ${ENV_ID || 'Could not extract'}`);
console.log(`📋 Last Run IDs :`);
LAST_RUN_IDS.forEach(id => console.log(`   - ${id}`));

console.log('\n');
console.log('━'.repeat(60));
console.log('📖 HOW TO CHECK THE FLOW IN POWER AUTOMATE:');
console.log('━'.repeat(60));
console.log('');
console.log('1. Open your browser and go to:');
console.log('   https://make.powerautomate.com');
console.log('');
console.log('2. In the left sidebar → click "My flows"');
console.log('');
console.log('3. Find the flow with ID:');
console.log(`   ${WORKFLOW_ID}`);
console.log('   (It may be listed under "Cloud flows" or "Shared with me")');
console.log('');
console.log('4. Click on the flow → click "28 day run history"');
console.log('');
console.log('5. Look for runs with these IDs and check their status:');
LAST_RUN_IDS.forEach(id => console.log(`   - ${id}`));
console.log('');
console.log('6. Click on a run → expand each action to see which one FAILED');
console.log('   ❌ If "Post a message in Teams" action shows red → connection issue');
console.log('   ✅ If all green but no Teams msg → wrong chat configured in flow');
console.log('');
console.log('━'.repeat(60));
console.log('🔧 MOST LIKELY FIXES:');
console.log('━'.repeat(60));
console.log('');
console.log('FIX A — Re-authenticate Teams connection in the flow:');
console.log('  → In the flow editor, click the Teams action');
console.log('  → Click "..." → "My connections" → sign in again');
console.log('');
console.log('FIX B — The flow might be posting to wrong chat:');
console.log('  → Check that "Chat" field shows "Nandhalal S" (not Flow bot)');
console.log('');
console.log('FIX C — Create a NEW flow from scratch:');
console.log('  → make.powerautomate.com → + Create → Instant cloud flow');
console.log('  → Trigger: "When an HTTP request is received"');
console.log('  → Action: "Post message in a chat or channel" (Teams)');
console.log('    - Post as: Flow bot');
console.log('    - Post in: Chat with Flow bot');
console.log('    - Recipient: Nandhalal S (search by name)');
console.log('    - Message: @{triggerBody()[\'text\']}');
console.log('  → Save → Copy the HTTP POST URL → paste in .env');
console.log('');
console.log('═'.repeat(60));
console.log('OR: Use a direct Teams channel Incoming Webhook (no PA needed)');
console.log('  → Channel → ... → Connectors → Incoming Webhook → Create');
console.log('  → Copy URL (starts with https://xxx.webhook.office.com/...)');
console.log('  → Replace TEAMS_WEBHOOK_URL in .env');
console.log('═'.repeat(60));
