const { Pool } = require('pg');

const pool = new Pool({
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD,
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    database: process.env.DB_NAME || 'finledger_db',
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 2000

});

pool.on('error', (err) => {
    console.error('Unexpected error on idle PostgreSQL client', err);
    process.exit(-1);

})

module.exports = {
    query: (text, params) =>
        pool.query(text, params),
    getClient: () => pool.connect(),
};