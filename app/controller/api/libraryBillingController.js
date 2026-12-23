// =====================================================================
// Kridemy Library - paid plan ($4.99/month, Stripe)
// Purane creation/dashboard subscription flow ko touch nahi karta:
//  - alag LibraryAccount fields
//  - metadata.purchaseType = "library_subscription" (baaki webhooks ise ignore karte hain)
//  - alag webhook endpoint + secret (STRIPE_LIBRARY_WEBHOOK_SECRET)
// =====================================================================
const mongoose = require("mongoose");
const stripe = require("../../../utils/stripe");
const lib = require("../../../utils/library");
const LibraryAccount = require("../../models/LibraryAccount");
const LibraryBorrow = require("../../models/LibraryBorrow");
const User = require("../../models/User");
const LibraryBillingEvent = require("../../models/LibraryBillingEvent");

const FRONTEND_URL = () => (process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "");
const isValidId = (v) => mongoose.Types.ObjectId.isValid(String(v || ""));

const fail = (res, status, message, code) => res.status(status).json({ error: true, code, message });

const usageFor = async (userId) => {
    const settings = await lib.getLibrarySettings();
    const account = await lib.getAccount(userId);
    return lib.getUsageSummary(account, settings);
};

// Stripe subscription id (invoice ke purane aur naye API shape dono)
const subIdFromInvoice = (invoice) =>
    invoice?.subscription ||
    invoice?.parent?.subscription_details?.subscription ||
    invoice?.lines?.data?.[0]?.parent?.subscription_item_details?.subscription ||
    null;

// =====================================================================
// POST /library/subscribe  -> Stripe Checkout URL
// =====================================================================
const startCheckout = async (req, res) => {
    try {
        const userId = String(req.user.login_data._id);
        const settings = await lib.getLibrarySettings();
        if (!settings.enabled) return fail(res, 403, "The Kridemy Library is currently unavailable.", "LIBRARY_DISABLED");

        const account = await lib.getAccount(userId);

        if (lib.isPaidActive(account)) {
            return fail(
                res, 409,
                account.cancelAtPeriodEnd
                    ? "Your paid library plan is still active. Resume it instead of buying again."
                    : "You are already on the paid library plan.",
                account.cancelAtPeriodEnd ? "RESUME_INSTEAD" : "ALREADY_PAID"
            );
        }

        // Pehle wala subscription Stripe me abhi bhi chalu ho (webhook miss) -> double charge mat karo
        if (account.stripeSubscriptionId) {
            try {
                const old = await stripe.subscriptions.retrieve(account.stripeSubscriptionId);
                if (lib.PAID_OK_STATUSES.includes(old.status)) {
                    await lib.syncFromStripeSubscription(old, userId);
                    return fail(res, 409, "You are already on the paid library plan.", "ALREADY_PAID");
                }
            } catch (e) {
                // purana subscription nahi mila -> naya chalega
            }
        }

        // Customer: library ka apna, warna user ka existing (sirf padhte hain, User me kuch nahi likhte)
        let customerId = account.stripeCustomerId;
        if (!customerId) {
            const user = await User.findById(userId).select("email firstname lastname stripeCustomerId").lean();
            customerId = user?.stripeCustomerId || null;
            if (!customerId) {
                const customer = await stripe.customers.create({
                    email: user?.email || undefined,
                    name: `${user?.firstname || ""} ${user?.lastname || ""}`.trim() || undefined,
                    metadata: { userId },
                });
                customerId = customer.id;
            }
            await LibraryAccount.updateOne({ userId }, { $set: { stripeCustomerId: customerId } });
        }

        const metadata = { purchaseType: lib.LIBRARY_PURCHASE_TYPE, libraryUserId: userId };

        const session = await stripe.checkout.sessions.create({
            mode: "subscription",
            customer: customerId,
            client_reference_id: userId,
            line_items: [{ price: lib.getLibraryPriceId(), quantity: 1 }],
            metadata,
            subscription_data: { metadata },
            success_url: `${FRONTEND_URL()}/my-library?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
            cancel_url: `${FRONTEND_URL()}/my-library?checkout=cancelled`,
        });

        return res.json({ error: false, data: { url: session.url } });
    } catch (err) {
        console.log("library startCheckout error:", err);
        return fail(res, 500, "Could not start checkout. Please try again.");
    }
};

// =====================================================================
// POST /library/subscription/confirm { sessionId }
// Checkout se wapas aate hi (webhook ka wait kiye bina) plan activate
// =====================================================================
const confirmCheckout = async (req, res) => {
    try {
        const userId = String(req.user.login_data._id);
        const { sessionId } = req.body;
        if (!sessionId || typeof sessionId !== "string" || !sessionId.startsWith("cs_")) {
            return fail(res, 400, "Invalid checkout session");
        }

        const session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ["subscription"] });

        // Sirf apna hi session (kisi aur ka session id bhej ke plan na le sake)
        if (session.metadata?.libraryUserId !== userId || session.metadata?.purchaseType !== lib.LIBRARY_PURCHASE_TYPE) {
            return fail(res, 403, "This checkout does not belong to you.");
        }

        if (session.status !== "complete" || !session.subscription) {
            return res.json({ error: false, data: { pending: true, usage: await usageFor(userId) } });
        }

        const stripeSub = typeof session.subscription === "string"
            ? await stripe.subscriptions.retrieve(session.subscription)
            : session.subscription;

        await lib.syncFromStripeSubscription(stripeSub, userId);
        return res.json({ error: false, data: { pending: false, usage: await usageFor(userId) } });
    } catch (err) {
        console.log("library confirmCheckout error:", err);
        return fail(res, 500, "Could not confirm the payment. It will update automatically in a moment.");
    }
};

// Teacher ka active borrowed bundle hai? (keep choice ke liye)
const ensureOwnActiveBorrow = async (userId, bundleId) => {
    if (!bundleId) return null;
    if (!isValidId(bundleId)) return false;
    const ok = await LibraryBorrow.exists({ teacherId: userId, bundleId, status: "active" });
    return ok ? bundleId : false;
};

// =====================================================================
// POST /library/subscription/cancel { keepBundleId }
// Billing period ke end tak paid chalega, phir free
// =====================================================================
const cancelSubscription = async (req, res) => {
    try {
        const userId = String(req.user.login_data._id);
        const account = await lib.getAccount(userId);

        if (!lib.isPaidActive(account) || !account.stripeSubscriptionId) {
            return fail(res, 400, "You don't have an active paid library plan.", "NOT_PAID");
        }

        const keep = await ensureOwnActiveBorrow(userId, req.body.keepBundleId);
        if (keep === false) return fail(res, 400, "Choose one of your borrowed bundles to keep.");

        const stripeSub = await stripe.subscriptions.update(account.stripeSubscriptionId, { cancel_at_period_end: true });
        await lib.syncFromStripeSubscription(stripeSub, userId);
        await LibraryAccount.updateOne({ userId }, { $set: { keepBundleId: keep || null } });

        return res.json({
            error: false,
            message: `Your paid plan stays active until ${lib.formatResetDate(account.currentPeriodEnd)}. After that you'll move to the free plan.`,
            data: { usage: await usageFor(userId) },
        });
    } catch (err) {
        console.log("library cancelSubscription error:", err);
        return fail(res, 500, "Could not cancel. Please try again.");
    }
};

// POST /library/subscription/resume
const resumeSubscription = async (req, res) => {
    try {
        const userId = String(req.user.login_data._id);
        const account = await lib.getAccount(userId);

        if (!lib.isPaidActive(account) || !account.stripeSubscriptionId || !account.cancelAtPeriodEnd) {
            return fail(res, 400, "There is no cancellation to undo.", "NOTHING_TO_RESUME");
        }

        const stripeSub = await stripe.subscriptions.update(account.stripeSubscriptionId, { cancel_at_period_end: false });
        await lib.syncFromStripeSubscription(stripeSub, userId);
        await LibraryAccount.updateOne({ userId }, { $set: { keepBundleId: null } });

        return res.json({ error: false, message: "Your paid library plan will continue.", data: { usage: await usageFor(userId) } });
    } catch (err) {
        console.log("library resumeSubscription error:", err);
        return fail(res, 500, "Could not resume. Please try again.");
    }
};

// POST /library/subscription/keep-bundle { bundleId }
const setKeepBundle = async (req, res) => {
    try {
        const userId = String(req.user.login_data._id);
        const keep = await ensureOwnActiveBorrow(userId, req.body.bundleId);
        if (!keep) return fail(res, 400, "Choose one of your borrowed bundles to keep.");
        await LibraryAccount.updateOne({ userId }, { $set: { keepBundleId: keep } });
        return res.json({ error: false, message: "Saved. This bundle will stay on the free plan.", data: { usage: await usageFor(userId) } });
    } catch (err) {
        console.log("library setKeepBundle error:", err);
        return fail(res, 500, "Something went wrong");
    }
};

// POST /library/subscription/update-card -> Stripe page sirf card badalne ke liye
const updateCard = async (req, res) => {
    try {
        const userId = String(req.user.login_data._id);
        const account = await lib.getAccount(userId);
        if (!account.stripeCustomerId || !account.stripeSubscriptionId) {
            return fail(res, 400, "You don't have a paid library plan.", "NOT_PAID");
        }
        const portal = await stripe.billingPortal.sessions.create({
            customer: account.stripeCustomerId,
            return_url: `${FRONTEND_URL()}/my-library`,
            flow_data: { type: "payment_method_update" },
        });
        return res.json({ error: false, data: { url: portal.url } });
    } catch (err) {
        console.log("library updateCard error:", err);
        return fail(res, 500, "Could not open the card update page.");
    }
};

// =====================================================================
// GET /library/subscription/history
// Payments: Stripe invoices (sirf library price). Events: LibraryBillingEvent.
// =====================================================================
const EVENT_LABELS = {
    upgraded: "Upgraded to Paid Library",
    cancel_scheduled: "Cancellation scheduled",
    resumed: "Cancellation undone",
    payment_failed: "Payment failed",
    moved_to_free: "Moved to free plan",
};

// Invoice line kis price ki hai (Stripe ke purane aur naye API shape)
const linePriceId = (line) =>
    line?.price?.id || line?.pricing?.price_details?.price || line?.plan?.id || null;

const getBillingHistory = async (req, res) => {
    try {
        const userId = String(req.user.login_data._id);
        const account = await LibraryAccount.findOne({ userId }).lean();

        const events = await LibraryBillingEvent.find({ userId }).sort({ createdAt: -1 }).limit(100).lean();
        const items = events.map((e) => ({
            _id: String(e._id),
            date: e.createdAt,
            kind: "event",
            type: e.type,
            label: EVENT_LABELS[e.type] || e.type,
            amount: null,
            detail: e.type === "cancel_scheduled" && e.meta?.endsAt
                ? `Paid plan active until ${lib.formatResetDate(e.meta.endsAt)}`
                : e.type === "moved_to_free" && e.meta
                    ? `${e.meta.kept ?? 0} bundle kept, ${e.meta.returned ?? 0} returned`
                    : "",
        }));

        let paymentsAvailable = true;
        if (account?.stripeCustomerId) {
            try {
                const priceId = lib.getLibraryPriceId();
                const invoices = await stripe.invoices.list({ customer: account.stripeCustomerId, limit: 100 });
                invoices.data
                    .filter((inv) => (inv.lines?.data || []).some((l) => linePriceId(l) === priceId))
                    .filter((inv) => inv.status !== "draft")
                    .forEach((inv) => {
                        const paid = inv.status === "paid";
                        items.push({
                            _id: inv.id,
                            date: new Date(inv.created * 1000),
                            kind: "payment",
                            type: paid ? (inv.billing_reason === "subscription_create" ? "first_payment" : "renewal_payment") : "payment_due",
                            label: paid
                                ? (inv.billing_reason === "subscription_create" ? "First payment" : "Renewal payment")
                                : inv.status === "void" ? "Invoice voided" : "Payment pending",
                            amount: (paid ? inv.amount_paid : inv.amount_due) / 100,
                            currency: inv.currency,
                            paid,
                            receiptUrl: inv.hosted_invoice_url || null,
                            pdfUrl: inv.invoice_pdf || null,
                            detail: inv.number ? `Invoice ${inv.number}` : "",
                        });
                    });
            } catch (e) {
                console.log("library history: stripe invoices failed", e?.message);
                paymentsAvailable = false;
            }
        }

        items.sort((a, b) => new Date(b.date) - new Date(a.date));
        const totalSpent = items.filter((i) => i.kind === "payment" && i.paid).reduce((s, i) => s + (i.amount || 0), 0);

        return res.json({ error: false, data: { items, totalSpent, paymentsAvailable } });
    } catch (err) {
        console.log("library getBillingHistory error:", err);
        return fail(res, 500, "Could not load library billing history");
    }
};

// =====================================================================
// Webhook: POST /api/library/webhook (raw body)
// =====================================================================
const libraryWebhook = async (req, res) => {
    const secret = process.env.STRIPE_LIBRARY_WEBHOOK_SECRET;
    if (!secret) {
        console.log("❌ STRIPE_LIBRARY_WEBHOOK_SECRET missing");
        return res.status(500).send("Webhook not configured");
    }

    let event;
    try {
        event = stripe.webhooks.constructEvent(req.body, req.headers["stripe-signature"], secret);
    } catch (err) {
        console.log("❌ Library webhook signature failed:", err.message);
        return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    try {
        const obj = event.data.object;
        const isLibraryMeta = (m) => m?.purchaseType === lib.LIBRARY_PURCHASE_TYPE;

        if (event.type === "checkout.session.completed") {
            if (isLibraryMeta(obj.metadata) && obj.subscription) {
                const sub = await stripe.subscriptions.retrieve(typeof obj.subscription === "string" ? obj.subscription : obj.subscription.id);
                await lib.syncFromStripeSubscription(sub, obj.metadata.libraryUserId);
            }
        } else if (
            event.type === "customer.subscription.created" ||
            event.type === "customer.subscription.updated" ||
            event.type === "customer.subscription.deleted"
        ) {
            if (isLibraryMeta(obj.metadata)) {
                // Event purana ho sakta hai -> hamesha latest state Stripe se
                const sub = event.type === "customer.subscription.deleted"
                    ? obj
                    : await stripe.subscriptions.retrieve(obj.id);
                await lib.syncFromStripeSubscription(sub);
            }
        } else if (
            event.type === "invoice.paid" ||
            event.type === "invoice.payment_succeeded" ||
            event.type === "invoice.payment_failed"
        ) {
            const subId = subIdFromInvoice(obj);
            if (subId) {
                const sub = await stripe.subscriptions.retrieve(subId);
                if (isLibraryMeta(sub.metadata)) await lib.syncFromStripeSubscription(sub);
            }
        }

        return res.json({ received: true });
    } catch (err) {
        console.log("❌ Library webhook error:", err);
        return res.status(500).json({ message: "Webhook failed" }); // Stripe retry karega
    }
};

module.exports = {
    startCheckout,
    confirmCheckout,
    cancelSubscription,
    resumeSubscription,
    setKeepBundle,
    updateCard,
    getBillingHistory,
    libraryWebhook,
};
