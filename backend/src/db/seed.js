require('dotenv').config();
const { v4: uuidv4 } = require('uuid');
const db = require('../config/db.js');

async function seedData() {
    console.log('🌱 Seeding initial test data into PostgreSQL...');
    const client = await db.getClient();

    try {
        await client.query('BEGIN');

        // Clean existing test data (Optional)
        await client.query('DELETE FROM outbox_events');
        await client.query('DELETE FROM ledger_entries');
        await client.query('DELETE FROM transactions');
        await client.query('DELETE FROM accounts');
        await client.query('DELETE FROM users');

        // 1. Create 2 Users
        const userA_Id = uuidv4();
        const userB_Id = uuidv4();

        await client.query(
            `INSERT INTO users (id, name, email) VALUES 
             ($1, 'Tanuj', 'tanuj@example.com'),
             ($2, 'Aman', 'aman@example.com')`,
            [userA_Id, userB_Id]
        );

        // 2. Create 2 Accounts
        // Note: Amounts are in paise (₹10,000 = 1000000 paise, ₹1,000 = 100000 paise)
        const accountA_Id = uuidv4();
        const accountB_Id = uuidv4();

        await client.query(
            `INSERT INTO accounts (id, user_id, account_number, balance) VALUES 
             ($1, $2, 'ACC_10001', 1000000),
             ($3, $4, 'ACC_10002', 100000)`,
            [accountA_Id, userA_Id, accountB_Id, userB_Id]
        );

        await client.query('COMMIT');

        console.log('✅ Seeding completed successfully!');
        console.log('--------------------------------------------------');
        console.log(`Account A (Tanuj) ID: ${accountA_Id}  | Balance: ₹10,000 (1000000 paise)`);
        console.log(`Account B (Aman)  ID: ${accountB_Id}  | Balance: ₹1,000  (100000 paise)`);
        console.log('--------------------------------------------------');
        console.log('💡 Copy these two Account IDs for testing the transfer API!');

    } catch (error) {
        await client.query('ROLLBACK');
        console.error('❌ Seeding failed:', error);
    } finally {
        client.release();
        process.exit();
    }
}

seedData();
