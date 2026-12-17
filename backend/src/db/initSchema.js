require('dotenv').config();
const fs = require('fs');
const path = require('path');
const db = require('../config/db.js');

async function initSchema() {
    const schemaPath = path.join(__dirname, '..', 'config', 'schema.sql');
    const sql = fs.readFileSync(schemaPath, 'utf8');

    try {
        console.log('Applying database schema from schema.sql...');
        await db.query(sql);
        console.log('Database schema applied successfully!');
    } catch (error) {
        console.error('Failed to apply database schema:', error.message);
        process.exitCode = 1;
    } finally {
        process.exit();
    }
}

initSchema();
