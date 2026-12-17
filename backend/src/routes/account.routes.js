const express = require('express');
const router = express.Router();

const accountController = require('../controllers/account.controller.js');

router.get('/', accountController.listAccounts);
router.post('/', accountController.createAccount);
router.get('/:id', accountController.getAccount);
router.get('/:id/ledger', accountController.getAccountLedger);

module.exports = router;
