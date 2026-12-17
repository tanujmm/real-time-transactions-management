const redis = require('../config/redis.js')

const IDEMPOTENCY_EXPIRY = 60 * 60 * 24;

const IN_PROGRESS_LOCK_EXPIRY = 120;

async function idempotencyMiddleware(req, res, next) {

    const idempotencyKey = req.headers['x-idempotency-key'];

    if (!idempotencyKey) {
        return res.status(400).json({
            error: 'Missing required header: x-idempotency-key'
        });
    }

    const redisKey = `idemp:${idempotencyKey}`;

    try {
        const acquiredLock = await redis.set(
            redisKey,
            JSON.stringify({
                status: 'IN_PROGRESS'
            }),
            'EX',
            IN_PROGRESS_LOCK_EXPIRY,
            'NX'
        );

        if (!acquiredLock) {
            const cachedData = await redis.get(redisKey);
            if (!cachedData) {
                return res.status(409).json({
                    error: 'Idempotency key state expired, please retry the request.'
                });
            }

            const parsed = JSON.parse(cachedData);
            if (parsed.status === 'IN_PROGRESS') {
                return res.status(409).json({
                    error: 'A request with this idempotency key is currently being processed. Please wait.'
                });
            }

            if (parsed.status === 'COMPLETED') {
                res.setHeader('X-Cache-Lookup', 'HIT');
                return res.status(parsed.statusCode || 200).json(parsed.body);
            }
        }

        const originalJson = res.json.bind(res);
        res.json = (body) => {
            if (res.statusCode >= 200 && res.statusCode < 300) {
                const cachePayload = {
                    status: 'COMPLETED',
                    statusCode: res.statusCode,
                    body: body
                };

                redis.set(redisKey, JSON.stringify(cachePayload), 'EX', IDEMPOTENCY_EXPIRY).catch((err) => {
                    console.error('Failed to cache idempotency response in Redis:', err.message);
                });
            } else {
                redis.del(redisKey).catch((err) => {
                    console.error('Failed to release idempotency lock in Redis:', err.message);
                });
            }
            return originalJson(body);
        };
        req.idempotencyKey = idempotencyKey;
        next();

    } catch (error) {
        console.error('Error In Idempotency Middleware', error);
        next(error);
    }

}

module.exports = idempotencyMiddleware;