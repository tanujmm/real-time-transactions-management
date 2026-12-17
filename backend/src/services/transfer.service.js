const { v4: uuidv4 } = require('uuid')
const db = require("../config/db.js");

class TransferService {

    async transferMoney({
        idempotencyKey, fromAccountId, toAccountId, amount
    }) {

        if (fromAccountId === toAccountId) {
            throw new Error('Cannot transfer money on the same account')
        }

        if (!Number.isInteger(amount) || amount <= 0) {
            throw new Error('Invalid amount. Amount should be a positive integer')
        }

        const client = await db.getClient();

        try {

            await client.query('BEGIN');

            const existingTxRes = await client.query(
                `SELECT id, from_account_id, to_account_id, amount, status FROM transactions WHERE idempotency_key = $1`,
                [idempotencyKey]
            );

            if (existingTxRes.rows.length > 0) {
                const existing = existingTxRes.rows[0];
                await client.query('COMMIT');
                return {
                    success: true,
                    transactionId: existing.id,
                    fromAccountId: existing.from_account_id,
                    toAccountId: existing.to_account_id,
                    amount: Number(existing.amount),
                    status: existing.status,
                    duplicate: true
                };
            }

            const accountIds = [fromAccountId, toAccountId].sort();

            const lockQuery = `SELECT id, balance from accounts where id IN ($1,$2) ORDER BY id FOR UPDATE`;

            const accountRes = await client.query(lockQuery, accountIds);

            if (accountRes.rows.length !== 2) {
                throw new Error('One or both accounts do not exist');
            }

            const sender = accountRes.rows.find(acc => acc.id === fromAccountId)
            const receiver = accountRes.rows.find(acc => acc.id === toAccountId)

            const senderBalance = BigInt(sender.balance);
            const transferAmount = BigInt(amount);

            if (senderBalance < transferAmount) {
                throw new Error('Insufficient Balance')
            }

            await client.query(`UPDATE accounts SET balance=balance-$1, updated_at=NOW() where id=$2`, [amount, fromAccountId]);

            await client.query(`UPDATE accounts SET balance=balance+$1 ,updated_at=NOW() where id=$2`, [amount, toAccountId]);


            //  Insert Into Transaction Record Table

            const transactionId = uuidv4();

            await client.query(`INSERT INTO transactions(id, idempotency_key, from_account_id, to_account_id, amount, status) VALUES($1,$2,$3,$4,$5,'COMPLETED')`, [transactionId, idempotencyKey, fromAccountId, toAccountId, amount]);


            //   Insert Into Ledger Table For Sender
            // Debit Entry

            await client.query(`INSERT INTO ledger_entries(id,transaction_id,account_id,type,amount) VALUES($1,$2,$3,'DEBIT',$4)`, [uuidv4(), transactionId, fromAccountId, amount]);

            // Credit Entry

            await client.query(`INSERT INTO ledger_entries(id,transaction_id,account_id,type,amount) VALUES ($1, $2, $3, 'CREDIT', $4)`, [uuidv4(), transactionId, toAccountId, amount]);


            const outboxId = uuidv4();

            const eventPayload = {
                transactionId,
                fromAccountId,
                toAccountId,
                amount,
                timestamp: new Date().toISOString()
            };

            await client.query(`INSERT INTO outbox_events(id,event_type,payload,status)  VALUES($1,'TRANSFER_COMPLETED',$2,'PENDING')`, [outboxId, JSON.stringify(eventPayload)]);



            await client.query('COMMIT');

            return {
                success: true,
                transactionId,
                fromAccountId,
                toAccountId,
                amount,
                status: 'COMPLETED'
            };

        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    async listTransfers({ accountId, limit = 50 }) {
        const params = [];
        let whereClause = '';

        if (accountId) {
            params.push(accountId);
            whereClause = `WHERE from_account_id = $1 OR to_account_id = $1`;
        }

        params.push(limit);
        const limitPlaceholder = `$${params.length}`;

        const result = await db.query(
            `SELECT id, idempotency_key, from_account_id, to_account_id, amount, status, failure_reason, created_at
             FROM transactions
             ${whereClause}
             ORDER BY created_at DESC
             LIMIT ${limitPlaceholder}`,
            params
        );

        return result.rows;
    }

    async getTransferById(transactionId) {
        const txRes = await db.query(
            `SELECT id, idempotency_key, from_account_id, to_account_id, amount, status, failure_reason, created_at
             FROM transactions
             WHERE id = $1`,
            [transactionId]
        );

        if (txRes.rows.length === 0) {
            return null;
        }

        const ledgerRes = await db.query(
            `SELECT id, transaction_id, account_id, type, amount, created_at
             FROM ledger_entries
             WHERE transaction_id = $1
             ORDER BY created_at ASC`,
            [transactionId]
        );

        return {
            ...txRes.rows[0],
            ledger_entries: ledgerRes.rows
        };
    }

}

module.exports = new TransferService()