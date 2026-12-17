const accountService = require('../services/account.service.js');

class AccountController {
    async listAccounts(req, res, next) {
        try {
            const accounts = await accountService.listAccounts();
            return res.status(200).json({ data: accounts });
        } catch (error) {
            next(error);
        }
    }

    async getAccount(req, res, next) {
        try {
            const account = await accountService.getAccountById(req.params.id);
            if (!account) {
                return res.status(404).json({ error: 'Account not found' });
            }
            return res.status(200).json({ data: account });
        } catch (error) {
            next(error);
        }
    }

    async getAccountLedger(req, res, next) {
        try {
            const parsedLimit = parseInt(req.query.limit || '50', 10);
            const limit = Number.isInteger(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 100) : 50;

            const ledger = await accountService.getAccountLedger(req.params.id, limit);
            if (!ledger) {
                return res.status(404).json({ error: 'Account not found' });
            }
            return res.status(200).json({ data: ledger });
        } catch (error) {
            next(error);
        }
    }

    async createAccount(req, res, next) {
        try {
            const { name, email, accountNumber, initialBalance = 0, currency = 'INR' } = req.body;

            if (!name || !email || typeof name !== 'string' || typeof email !== 'string') {
                return res.status(400).json({ error: 'name and email are required strings' });
            }

            if (!Number.isInteger(initialBalance) || initialBalance < 0) {
                return res.status(400).json({ error: 'initialBalance must be a non-negative integer' });
            }

            if (typeof currency !== 'string' || currency.trim().length !== 3) {
                return res.status(400).json({ error: 'currency must be a 3-letter ISO code' });
            }

            const account = await accountService.createAccount({
                name: name.trim(),
                email: email.trim().toLowerCase(),
                accountNumber: typeof accountNumber === 'string' ? accountNumber.trim() : undefined,
                initialBalance,
                currency: currency.trim().toUpperCase()
            });

            return res.status(201).json({
                message: 'Account created successfully',
                data: account
            });
        } catch (error) {
            if (error.code === '23505') {
                return res.status(409).json({ error: 'Account number already exists' });
            }
            next(error);
        }
    }
}

module.exports = new AccountController();
