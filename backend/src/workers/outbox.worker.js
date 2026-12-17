require('dotenv').config();
const crypto = require('crypto');
const db = require('../config/db.js');

const POLL_INTERVAL_MS = 3000;
const BATCH_SIZE = 10;
const MAX_RETRIES = 3;
const BASE_BACKOFF_SECONDS = 5;
const DEFAULT_WEBHOOK_TIMEOUT_MS = 5000;

class OutboxWorker {
    constructor(options = {}) {
        this.isRunning = false;
        this.timer = null;
        this.activeBatchPromise = null;
        this.webhookUrl = options.webhookUrl ?? process.env.OUTBOX_WEBHOOK_URL ?? '';
        this.webhookSecret = options.webhookSecret ?? process.env.OUTBOX_WEBHOOK_SECRET ?? '';
        const parsedTimeout = parseInt(
            options.webhookTimeoutMs ?? process.env.OUTBOX_WEBHOOK_TIMEOUT_MS ?? `${DEFAULT_WEBHOOK_TIMEOUT_MS}`,
            10
        );
        this.webhookTimeoutMs = Number.isInteger(parsedTimeout) && parsedTimeout > 0
            ? parsedTimeout
            : DEFAULT_WEBHOOK_TIMEOUT_MS;
    }

    start() {
        if (this.isRunning) return;
        this.isRunning = true;
        const mode = this.webhookUrl ? `Webhook (${this.webhookUrl})` : 'Simulated console delivery (no OUTBOX_WEBHOOK_URL set)';
        console.log(`Outbox Worker started! Mode: ${mode}`);
        this.poll();
    }

    async stop() {
        this.isRunning = false;
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        if (this.activeBatchPromise) {
            await this.activeBatchPromise;
        }
        console.log('Outbox Worker stopped gracefully.');
    }

    async poll() {
        if (!this.isRunning) return;

        try {
            this.activeBatchPromise = this.processBatch();
            await this.activeBatchPromise;
        } catch (error) {
            console.error('Error processing outbox batch:', error.message);
        } finally {
            this.activeBatchPromise = null;
            if (this.isRunning) {
                this.timer = setTimeout(() => this.poll(), POLL_INTERVAL_MS);
            }
        }
    }

    async processBatch() {
        const client = await db.getClient();

        try {
            await client.query('BEGIN');

            const selectQuery = `
                SELECT id, event_type, payload, retry_count
                FROM outbox_events
                WHERE status = 'PENDING'
                  AND (next_retry_at IS NULL OR next_retry_at <= NOW())
                ORDER BY created_at ASC
                LIMIT $1
                FOR UPDATE SKIP LOCKED;
            `;
            const res = await client.query(selectQuery, [BATCH_SIZE]);

            if (res.rows.length === 0) {
                await client.query('COMMIT');
                return;
            }

            console.log(`Found ${res.rows.length} pending event(s) to process.`);

            for (let idx = 0; idx < res.rows.length; idx++) {
                const event = res.rows[idx];
                const savepointName = `sp_event_${idx}`;

                await client.query(`SAVEPOINT ${savepointName}`);
                try {
                    await this.deliverEvent(event, client);
                    await client.query(`RELEASE SAVEPOINT ${savepointName}`);
                } catch (savepointErr) {
                    await client.query(`ROLLBACK TO SAVEPOINT ${savepointName}`);
                    console.error(`Failed to persist outcome for event ${event.id}:`, savepointErr.message);
                }
            }

            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    buildSignature(rawBody) {
        if (!this.webhookSecret) return null;
        return crypto
            .createHmac('sha256', this.webhookSecret)
            .update(rawBody)
            .digest('hex');
    }

    async dispatchWebhook(event) {
        const bodyObject = {
            eventId: event.id,
            eventType: event.event_type,
            payload: event.payload,
            dispatchedAt: new Date().toISOString()
        };
        const rawBody = JSON.stringify(bodyObject);

        const headers = {
            'Content-Type': 'application/json',
            'X-Event-Id': event.id,
            'X-Event-Type': event.event_type
        };

        const signature = this.buildSignature(rawBody);
        if (signature) {
            headers['X-Webhook-Signature'] = `sha256=${signature}`;
        }

        const response = await fetch(this.webhookUrl, {
            method: 'POST',
            headers,
            body: rawBody,
            signal: AbortSignal.timeout(this.webhookTimeoutMs)
        });

        if (!response.ok) {
            const responseText = await response.text().catch(() => '');
            throw new Error(`Webhook responded with HTTP ${response.status}${responseText ? `: ${responseText.slice(0, 200)}` : ''}`);
        }
    }

    async deliverEvent(event, client) {
        try {
            const payload = event.payload;

            if (this.webhookUrl) {
                await this.dispatchWebhook(event);
                console.log(`[Webhook Delivered] Type: ${event.event_type} | ID: ${event.id}`);
            } else {
                console.log(`[Simulated Delivery] Type: ${event.event_type} | ID: ${event.id}`);
                console.log(`Notification: Receiver ${payload.toAccountId} credited with ${payload.amount} paise`);
            }

            await client.query(
                `UPDATE outbox_events
                 SET status = 'PROCESSED',
                     processed_at = NOW(),
                     last_error = NULL
                 WHERE id = $1`,
                [event.id]
            );
        } catch (err) {
            console.error(`Failed to deliver event ${event.id}:`, err.message);

            const newRetryCount = event.retry_count + 1;
            const newStatus = newRetryCount >= MAX_RETRIES ? 'FAILED' : 'PENDING';
            const backoffSeconds = BASE_BACKOFF_SECONDS * Math.pow(2, event.retry_count);
            const nextRetryAt = newStatus === 'PENDING'
                ? new Date(Date.now() + backoffSeconds * 1000)
                : null;

            await client.query(
                `UPDATE outbox_events
                 SET retry_count = $1,
                     status = $2,
                     last_error = $3,
                     next_retry_at = COALESCE($4, next_retry_at)
                 WHERE id = $5`,
                [newRetryCount, newStatus, err.message, nextRetryAt, event.id]
            );
        }
    }
}

if (require.main === module) {
    const worker = new OutboxWorker();
    worker.start();

    const shutdown = async (signal) => {
        console.log(`Received ${signal}, shutting down Outbox Worker...`);
        await worker.stop();
        process.exit(0);
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
}

module.exports = OutboxWorker;
