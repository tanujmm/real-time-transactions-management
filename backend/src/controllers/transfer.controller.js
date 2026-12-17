const transferService = require('../services/transfer.service.js')

class TransferController {
    async handleTransfer(req, res, next) {
        try {

            const { fromAccountId, toAccountId, amount } = req.body;
            const idempotencyKey = req.idempotencyKey;

            if (!fromAccountId || !toAccountId || amount === undefined || amount === null || amount === '') {
                return res.status(400).json({
                    error: 'fromAccountId, toAccountId, and amount are required'
                })
            }

            if (typeof fromAccountId !== 'string' || typeof toAccountId !== 'string') {
                return res.status(400).json({
                    error: 'fromAccountId and toAccountId must be valid strings'
                })
            }

            const isValidInteger = (typeof amount === 'number' && Number.isInteger(amount)) ||
                (typeof amount === 'string' && /^\d+$/.test(amount.trim()));
            const numericAmount = Number(amount);

            if (!isValidInteger || !Number.isSafeInteger(numericAmount) || numericAmount <= 0) {
                return res.status(400).json({
                    error: 'amount must be a positive integer'
                })
            }

            const result = await transferService.transferMoney({
                idempotencyKey,
                fromAccountId: fromAccountId.trim(),
                toAccountId: toAccountId.trim(),
                amount: numericAmount
            })

            return res.status(200).json({
                message: 'Transfer completed successfully',
                data: result
            });

        } catch (error) {
            if (error.message === 'Insufficient Balance' || error.message === 'One or both accounts do not exist' || error.message === 'Cannot transfer money on the same account') {
                return res.status(400).json({ error: error.message })
            }
            next(error)
        }
    }

    async listTransfers(req, res, next) {
        try {
            const parsedLimit = parseInt(req.query.limit || '50', 10);
            const limit = Number.isInteger(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 100) : 50;
            const accountId = typeof req.query.accountId === 'string' && req.query.accountId.trim()
                ? req.query.accountId.trim()
                : undefined;

            const transfers = await transferService.listTransfers({ accountId, limit });
            return res.status(200).json({ data: transfers });
        } catch (error) {
            next(error);
        }
    }

    async getTransfer(req, res, next) {
        try {
            const transfer = await transferService.getTransferById(req.params.id);
            if (!transfer) {
                return res.status(404).json({ error: 'Transaction not found' });
            }
            return res.status(200).json({ data: transfer });
        } catch (error) {
            next(error);
        }
    }
}
module.exports = new TransferController();
