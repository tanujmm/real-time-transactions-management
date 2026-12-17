const express = require('express')

const transferRoutes = require('../src/routes/transfer.routes.js')
const accountRoutes = require('../src/routes/account.routes.js')

const app = express();

app.use(express.json())

app.get('/health', (req, res) => {
    res.status(200).json({
        status: 'UP',
        timestamp: new Date().toISOString(),
        service: 'Transaction Management Engine'
    })
})

app.use('/api/v1/accounts', accountRoutes);
app.use('/api/v1/transfers', transferRoutes);

app.use((err, req, res, next) => {
    console.error('Unhandled Server Error:', err);
    res.status(500).json({
        error: 'Internal Server Error',
        message: err.message
    });
});


module.exports = app;