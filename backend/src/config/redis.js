const Redis = require('ioredis');
const redis = new Redis({
    host: process.env.REDIS_HOST || '127.0.0.1',
    port: parseInt(process.env.REDIS_PORT || '6379', 10),

    retryStrategy(times) {
        const delay = Math.min(times * 50, 2000);
        return delay
    },
    maxRetriesPerRequest: 3,
});

redis.on('connect', () => {
    console.log('Connected to Redis Successfully');

})

redis.on('error', (err) => {
    console.error('Redis Connection error ', err.message);

})

module.exports = redis;