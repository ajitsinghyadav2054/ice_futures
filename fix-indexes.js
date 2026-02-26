/**
 * fix-indexes.js — One-time script to drop stale indexes and reset the collection
 *
 * Run this ONCE to clean up the MongoDB collection if you see:
 * "E11000 duplicate key error collection: ice_notices_db.notices index: link_1"
 *
 * Usage: node fix-indexes.js
 */

'use strict';

require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const mongoose = require('mongoose');

async function fixIndexes() {
    const uri = process.env.MONGODB_URI;
    console.log('🔌 Connecting to MongoDB...');
    await mongoose.connect(uri);

    const db = mongoose.connection.db;
    const collection = db.collection('notices');

    // List all current indexes
    const indexes = await collection.indexes();
    console.log('\n📋 Current indexes on ice_notices_db.notices:');
    indexes.forEach(idx => console.log(`  - ${idx.name}:`, JSON.stringify(idx.key)));

    // Drop ALL non-_id indexes so we can redefine them cleanly
    const toDrop = indexes.filter(idx => idx.name !== '_id_');
    if (toDrop.length === 0) {
        console.log('\n✅ No extra indexes to drop.');
    } else {
        for (const idx of toDrop) {
            console.log(`\n🗑️  Dropping index: "${idx.name}"`);
            await collection.dropIndex(idx.name);
            console.log(`   ✅ Dropped.`);
        }
    }

    // Drop all existing documents so the monitor can re-seed with good data
    const count = await collection.countDocuments();
    console.log(`\n🗄️  Found ${count} document(s) in collection.`);
    if (count > 0) {
        await collection.deleteMany({});
        console.log('🧹 Cleared all existing documents (monitor will re-scrape clean).');
    }

    // Create the correct index on noticeId
    await collection.createIndex({ noticeId: 1 }, { unique: true, name: 'noticeId_1' });
    console.log('\n✅ Created correct unique index: noticeId_1');

    await mongoose.disconnect();
    console.log('\n✅ Done! You can now run: npm start\n');
}

fixIndexes().catch(err => {
    console.error('❌ Error:', err.message);
    process.exit(1);
});
