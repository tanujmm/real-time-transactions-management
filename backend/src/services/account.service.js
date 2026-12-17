const { v4: uuidv4 } = require('uuid');
const db = require('../config/db.js');

class AccountService {
    async listAccounts() {
        const result = await db.query(
            `SELECT a.id, a.user_id, u.name AS owner_name, u.email AS owner_email,
                    a.account_number, a.balance, a.currency, a.created_at, a.updated_at
             FROM accounts a
             JOIN users u ON u.id = a.user_id
             ORDER BY a.created_at ASC`
        );
        return result.rows;
    }

    async getAccountById(accountId) {
        const result = await db.query(
            `SELECT a.id, a.user_id, u.name AS owner_name, u.email AS owner_email,
                    a.account_number, a.balance, a.currency, a.created_at, a.updated_at
             FROM accounts a
             JOIN users u ON u.id = a.user_id
             WHERE a.id = $1`,
            [accountId]
        );

        if (result.rows.length === 0) {
            return null;
        }
        return result.rows[0];
    }

    async getAccountLedger(accountId, limit = 50) {
        const account = await this.getAccountById(accountId);
        if (!account) {
            return null;
        }

        const result = await db.query(
            `SELECT id, transaction_id, account_id, type, amount, created_at
             FROM ledger_entries
             WHERE account_id = $1
             ORDER BY created_at DESC
             LIMIT $2`,
            [accountId, limit]
        );

        return {
            account,
            entries: result.rows
        };
    }

    async createAccount({ name, email, accountNumber, initialBalance = 0, currency = 'INR' }) {
        const client = await db.getClient();

        try {
            await client.query('BEGIN');

            let userRes = await client.query(
                `SELECT id, name, email FROM users WHERE email = $1`,
                [email]
            );

            let userId;
            if (userRes.rows.length > 0) {
                userId = userRes.rows[0].id;
            } else {
                userId = uuidv4();
                await client.query(
                    `INSERT INTO users (id, name, email) VALUES ($1, $2, $3)`,
                    [userId, name, email]
                );
            }

            const accountId = uuidv4();
            const generatedAccountNumber = accountNumber || `ACC_${Date.now()}`;

            const accRes = await client.query(
                `INSERT INTO accounts (id, user_id, account_number, balance, currency)
                 VALUES ($1, $2, $3, $4, $5)
                 RETURNING id, user_id, account_number, balance, currency, created_at, updated_at`,
                [accountId, userId, generatedAccountNumber, initialBalance, currency]
            );

            await client.query('COMMIT');
            return {
                ...accRes.rows[0],
                owner_name: name,
                owner_email: email
            };
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }
}

module.exports = new AccountService();
