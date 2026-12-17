require('dotenv').config();
const app = require('./src/app.js');
const db = require("./src/config/db.js")
const redis = require("./src/config/redis.js");

const PORT = process.env.PORT || 3000;


app.listen(PORT, () => {
    console.log(`Transaction Engine running on ${PORT}`);

})