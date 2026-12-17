require('dotenv').config();
const db = require('../config/db.js');

const POLL_INTERVAL_MS = 3000; // Har 3 second mein check karega
const BATCH_SIZE = 10;          // Ek baar mein 10 events uthayega

class OutboxWorker {
    constructor() {
        this.isRunning = false;
    }

    start() {
        this.isRunning = true;
        console.log('👷 Outbox Worker started! Polling for pending events...');
        this.poll();
    }

    stop() {
        this.isRunning = false;
        console.log('🛑 Outbox Worker stopped.');
    }

    async poll() {
        if (!this.isRunning) return;

        try {
            await this.processBatch();
        } catch (error) {
            console.error('❌ Error processing outbox batch:', error.message);
        } finally {
            // Next poll schedule karo
            setTimeout(() => this.poll(), POLL_INTERVAL_MS);
        }
    }

    async processBatch() {
        const client = await db.getClient();

        try {
            await client.query('BEGIN');

            // 1. Fetch pending events with SKIP LOCKED (Deadlock & Multi-worker safe)
            const selectQuery = `
                SELECT id, event_type, payload, retry_count
                FROM outbox_events
                WHERE status = 'PENDING'
                ORDER BY created_at ASC
                LIMIT $1
                FOR UPDATE SKIP LOCKED;
            `;
            const res = await client.query(selectQuery, [BATCH_SIZE]);

            if (res.rows.length === 0) {
                await client.query('COMMIT');
                return; // Koi pending event nahi hai
            }

            console.log(`📦 Found ${res.rows.length} pending event(s) to process.`);

            // 2. Process each event
            for (const event of res.rows) {
                await this.deliverEvent(event, client);
            }

            await client.query('COMMIT');

        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    async deliverEvent(event, client) {
        try {
            const payload = event.payload;

            // Yahan hum third-party service (SMS, Email, Webhook, ya RabbitMQ) ko simulate kar rahe hain
            console.log(`🚀 [Dispatching Event] Type: ${event.event_type} | ID: ${event.id}`);
            console.log(`📩 Notification Sent: Receiver ${payload.toAccountId} credited with ₹${payload.amount / 100}`);

            // 3. Mark event as PROCESSED
            await client.query(
                `UPDATE outbox_events 
                 SET status = 'PROCESSED' 
                 WHERE id = $1`,
                [event.id]
            );

            console.log(`✅ Event ${event.id} marked as PROCESSED`);

        } catch (err) {
            console.error(`❌ Failed to deliver event ${event.id}:`, err.message);

            // Agar 3 baar se zyada retry ho chuka hai toh FAILED mark karo
            const newRetryCount = event.retry_count + 1;
            const newStatus = newRetryCount >= 3 ? 'FAILED' : 'PENDING';

            await client.query(
                `UPDATE outbox_events 
                 SET retry_count = $1, status = $2 
                 WHERE id = $3`,
                [newRetryCount, newStatus, event.id]
            );
        }
    }
}

// Agar script ko direct run kiya jaye (e.g. node src/workers/outbox.worker.js)
if (require.main === module) {
    const worker = new OutboxWorker();
    worker.start();
}

module.exports = OutboxWorker;
