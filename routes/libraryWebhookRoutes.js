// Kridemy Library ($4.99) ka Stripe webhook - raw body chahiye, isliye bodyParser se pehle mount
const express = require("express");
const { libraryWebhook } = require("../app/controller/api/libraryBillingController");

const router = express.Router();

router.post("/library/webhook", express.raw({ type: "application/json" }), libraryWebhook);

module.exports = router;
