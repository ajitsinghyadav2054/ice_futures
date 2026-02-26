const mongoose = require('mongoose');
require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const { Notice } = require('./scraper/db');

async function main() {
    await mongoose.connect(process.env.MONGODB_URI);
    const count = await Notice.countDocuments();
    console.log(`Total notices in DB: ${count}`);
    const latest = await Notice.find().sort({ seenAt: -1 }).limit(10).lean();
    console.log(latest.map(n => `- ${n.title} (URL: ${n.url})`).join('\n'));
    await mongoose.disconnect();
}
main();
