const express = require('express');
const router = express.Router();
const multer = require('multer');

const { refinePrompt, generateComicImage, generateComicPDF, listComics, getComic, updateComicStatus, deleteComic, listUserComics, updateCountryForSeries, listComicsforPublic, addComicView, autoApproveComicAndCountry, regenerateComicPage, getSeriesScriptStatus, retryPartScript, } = require('../app/controller/api/comicController');
const { verify_otp, forgotPassword, resendOtp, resetPassword, submitPassword, test, privacys, signupWithEmail, loginWithEmail, updatePic, profileDetails, deletePic, deleteAccount, addCoins, addGems, changePassword, updateBackgroundImage, deleteBackgroundImage, updateBio } = require('../app/controller/api/userController');
const { authentication } = require('../app/middileware/authentication');
const { isAdmin, isAdminPanel } = require('../app/middileware/isAdmin');
const { loginLimiter, otpLimiter } = require('../app/middileware/rateLimit');
const { listAllComicsAdmin, approveComicStatusAdmin, getAdminComicDetails, assignModeratorRole, deleteUser, toggleUnlimited } = require('../app/controller/api/admin/adminComicController');
const { generateQuiz, getQuizByComic, publishQuiz } = require('../app/controller/api/quizController');
const { submitQuiz, doubleRewards } = require('../app/controller/api/submitQuizController');
const { getAllUsers } = require('../app/controller/api/admin/userController');
const { generateFAQs, listFAQs } = require('../app/controller/api/faqController');
const { generateDidYouKnow, listDidYouKnow } = require('../app/controller/api/didyouknowController');
const { createStyle, createTheme, getAllStyles, getAllThemes, updateStyle } = require('../app/controller/api/themeStyleController');
const { createSubject, deleteSubject, getAllSubjects, getConceptsBySubject, getComicsByConcept, saveSubjectPriority, updateSubject, getAllSubjectsForWeb } = require('../app/controller/api/subjectController');
const { signupWithUsername, loginWithUsername, bulkRegister, getMyClasses, getStudentsByClass, downloadClassStudents, getStudentsList, resetStudentPassword, deleteStudent, deleteAllStudents, addSingleStudent, getStudentTeachers, addStudentByUsername, removeAllStudents, removeStudent } = require('../app/controller/api/appAuthController');
const { createContact, getAllContacts, deleteContact } = require('../app/controller/api/contactController');
const { generateHardcoreQuiz, getHardcoreQuizByComic, submitHardcoreQuiz, buyPowerCard, getPowerCards, usePowerCard, buyGems, unlockHardcoreQuestion, getUnlockedQuestions, buyHardcoreQuestion, getBoughtQuestions, getAllBoughtQuestions, finishHardcoreQuiz, increaseUserHardcoreAttempts } = require('../app/controller/api/hardcoreQuizController');
const { getAllCountries } = require('../app/controller/api/countryController');
const { getChildActivity } = require('../app/controller/api/getChildActivity');
const { addChild, getMyChildren, removeChild } = require('../app/controller/api/parentController');
const { createImpression, upsertEcpm, listEcpm, comicRevenueReport } = require('../app/controller/api/impressionController');
const { createCheckoutSession, createSubscription, getActiveSubscription, getInvoices, cancelSubscription, createBillingPortal, getSubscriptionHistory, getMySubscription, upgradeSubscriptionImmediate, upgradeSubscriptionScheduled, downgradeSubscription, getScheduleStatus, getSavedPaymentMethod, createUpdateCardSession } = require('../app/controller/api/subscriptionController');
const { stripeWebhook } = require('../app/controller/api/stripeWebhookController');
const { createBundle, publishBundle, getMarketplace, purchaseBundle, getMyPurchases, getTeacherBundles, getBundleDetails, getTransactions, getMySales, getPurchasedBundleDetails, getComicReader, rateBundle, getBundleRatings, getTeacherSalesDashboard, getMarketplaceStatus, deleteBundle, updateBundle, getMyComicsForBundle, downloadComicPdf } = require('../app/controller/api/ComicBundle');
const { addToCart, removeFromCart, getCart, createCheckoutSessionforCart, completePurchase, createStripeAccount, createOnboardingLink, getPayoutStatus, getPaymentStatus, checkTeacherStripeStatus, getTeacherBalance, getTransferStatus, getTeacherPayouts, getTeacherInvoice, getStripeDashboardLink } = require('../app/controller/api/cart');
const { createCoupon, getCoupons, getCouponDetails, updateCoupon, deleteCoupon, createCouponBanner, getCouponBanners, getCouponBannerDetails, updateCouponBanner, deleteCouponBanner, getActiveCouponBanner } = require('../app/controller/api/admin/CouponController');
const { createFoundingTeacherCheckout, getFoundingTeacher, getFoundingTeacherPayment } = require('../app/controller/api/foundingTeacherController');
const { getMyCredits, createCreditCheckout } = require('../app/controller/api/creditController');
const { generateBundleThumbnail, uploadBundleThumbnail, getMyBundleThumbnails } = require('../app/controller/api/bundleThumbnailController');
const { getCatalogue, getMyLibrary, borrow: borrowLibraryBundle, getReturnPreview, returnBorrowed, replaceBorrowed, getLibraryBundle, getMyLibraryBundleIds } = require('../app/controller/api/libraryController');
const libraryAdmin = require('../app/controller/api/admin/libraryAdminController');
const libraryBilling = require('../app/controller/api/libraryBillingController');
const { requireRoles } = require('../app/middileware/isAdmin');
const { LIBRARY_ROLES } = require('../utils/library');

// Library sirf teachers (web "user") + admin. Role DB se check hota hai.
const isLibraryUser = requireRoles(LIBRARY_ROLES);



//******************************** routes started from here ***************************** */
// Website routes (email based)
router.post('/user/register', otpLimiter, signupWithEmail)
router.post('/user/login', loginLimiter, loginWithEmail)

// App routes (username based)
router.post('/app/register', signupWithUsername)
router.post('/app/login', loginLimiter, loginWithUsername)


// ------------------------------

router.post('/user/bulk-register', authentication, bulkRegister);
router.post("/user/add-student", authentication, addSingleStudent);
router.get('/user/get-students', authentication, getStudentsList);
router.post('/user/reset-student-password', authentication, resetStudentPassword);
router.post('/user/delete-student', authentication, deleteStudent);
router.post('/user/delete-all-students', authentication, deleteAllStudents);
router.get('/user/getStudentTeachers', authentication, getStudentTeachers);
router.post('/user/add-student-by-username', authentication, addStudentByUsername);
router.post('/user/removeStudent', authentication, removeStudent);
router.post('/user/removeAllStudents', authentication, removeAllStudents);

// ----------------------------------------


router.post('/user/forgotPassword', otpLimiter, forgotPassword)
router.post('/user/resetPassword', loginLimiter, resetPassword)
router.post('/user/resendOtp', otpLimiter, resendOtp)
router.post('/user/verify_otp', loginLimiter, verify_otp)
router.post('/user/submitPassword', loginLimiter, submitPassword)
router.post('/user/test', authentication, isAdmin, test)
//******************************** Authentication started from here ***************************** */
router.post('/user/updatePic', authentication, updatePic)
router.post('/user/deletePic', authentication, deletePic)
router.post('/user/updateBackgroundImage', authentication, updateBackgroundImage)
router.post('/user/deleteBackgroundImage', authentication, deleteBackgroundImage)
router.post('/user/updateBio', authentication, updateBio)
router.get('/user/getProfile', authentication, profileDetails)
router.post('/user/deleteAccount', authentication, deleteAccount)
router.post('/user/changePassword', authentication, changePassword)


//******************************** Prompt routes started from here ***************************** */
router.post("/user/create-themes", authentication, isAdmin, createTheme);
router.post("/user/create-styles", authentication, isAdmin, createStyle);
router.post("/user/update-style", authentication, isAdmin, updateStyle);
router.get("/user/getAllThemes", getAllThemes);
router.get("/user/getAllStyles", getAllStyles);

//******************************** Subject routes started from here ***************************** */
router.post("/user/create-subject", authentication, isAdmin, createSubject);
router.post("/user/delete-subject", authentication, isAdmin, deleteSubject);
router.get("/user/getallSubject", getAllSubjects);
router.get("/user/getAllSubjectsForWeb", getAllSubjectsForWeb);
router.post("/user/update-subject", authentication, isAdmin, updateSubject);
router.post("/user/subject-priority", authentication, isAdmin, saveSubjectPriority);

//******************************** Prompt routes started from here ***************************** */
router.post("/user/refine-prompt", authentication, refinePrompt)
router.post("/user/generate-comic", authentication, generateComicImage)
router.post("/user/generateComicPDF", authentication, generateComicPDF)
router.post("/user/comics/set-status", authentication, updateComicStatus);
router.post("/user/comics/auto-approve-country", authentication, autoApproveComicAndCountry);
router.get("/user/my-comics", authentication, listUserComics);
router.post("/user/regenerate-comic-page", authentication, regenerateComicPage);
// Progressive comic: parts ki script background me banti hai
router.get("/user/series/:seriesId/script-status", authentication, getSeriesScriptStatus);
router.post("/user/retry-part-script", authentication, retryPartScript);


router.post("/user/generate-faqs", authentication, generateFAQs);
router.post("/user/generate-didyouknow", authentication, generateDidYouKnow);
router.get("/user/comic-faqs/:comicId", listFAQs);
router.get("/user/comic-didyouknow/:comicId", listDidYouKnow);


// router.post("/user/thumbnail", generateComicThumbnail);

router.get("/user/comics", listComics);
router.get("/user/comics/:id", getComic);
router.get("/user/listComicsforPublic", listComicsforPublic);
router.post("/user/deleteComic", authentication, deleteComic);
router.post("/user/comic-view", authentication, addComicView);

router.get("/user/concepts-by-subject/:subjectId", getConceptsBySubject);
router.get("/user/concepts/:conceptId/comics", getComicsByConcept);

//******************************** ads routes routes started from here ***************************** */
router.patch("/user/add-coins", authentication, addCoins);
router.patch("/user/add-gems", authentication, addGems);

router.post("/user/impression", authentication, createImpression);
router.post("/user/ecpm", authentication, isAdmin, upsertEcpm);   // create/update (admin only)
router.get("/user/ecpm", authentication, isAdmin, listEcpm);      // list all (admin only)
router.get("/user/revenue/comics", authentication, isAdmin, comicRevenueReport); // admin only



//******************************** admin routes routes started from here ***************************** */
router.post("/user/child-activity", authentication, getChildActivity);
router.post("/user/parent-add-child", authentication, addChild);
router.get("/user/parent-my-children", authentication, getMyChildren);
router.post("/user/parent-remove-children", authentication, removeChild);


//******************************** admin routes routes started from here ***************************** */

router.get("/admin/comics", authentication, isAdminPanel, listAllComicsAdmin);
router.post("/admin/comics/status", authentication, isAdminPanel, approveComicStatusAdmin);
router.get("/admin/getAllUsers", authentication, isAdmin, getAllUsers);
router.get("/admin/comics/:id", authentication, isAdminPanel, getAdminComicDetails);
router.put("/admin/update-country", authentication, isAdminPanel, updateCountryForSeries);
router.post("/admin/assign-moderator", authentication, isAdmin, assignModeratorRole);
router.post("/admin/deleteUser", authentication, isAdmin, deleteUser)
router.post("/admin/unlimited", authentication, isAdmin, toggleUnlimited);


//******************************** quiz routes routes started from here ***************************** */

router.post("/user/generate-quiz", authentication, generateQuiz);
router.get("/user/comic/:id/quiz/:userId", getQuizByComic);
router.get("/user/comic/:id/quiz/", getQuizByComic);
router.post("/user/submit-quiz", authentication, submitQuiz);
router.post("/user/doubleRewards-quiz", authentication, doubleRewards);

router.post("/user/quiz/publish", authentication, publishQuiz);
//******************************** Hard core quiz routes routes started from here ***************************** */

router.post("/user/generate-hardcore-quiz", authentication, generateHardcoreQuiz);
//  Get Hardcore Quiz for a Comic (with userId - optional)
router.get("/user/comic/:id/hardcore-quiz/:userId", getHardcoreQuizByComic);
// Get Hardcore Quiz for a Comic (without userId)
router.get("/user/comic/:id/hardcore-quiz", getHardcoreQuizByComic);
router.post("/user/submit-hardcore-quiz", authentication, submitHardcoreQuiz);
router.post("/user/finish-hardcore-quiz", authentication, finishHardcoreQuiz);
router.post("/user/increase-Hardcore-quiz-Attempts", authentication, increaseUserHardcoreAttempts);


router.post("/user/buyPowerCard", authentication, buyPowerCard);
router.get("/user/getPowerCards", authentication, getPowerCards);
router.post("/user/usePowerCard", authentication, usePowerCard);
router.post("/user/buy-gems", authentication, buyGems);

router.post("/user/hardcore/buy-question", authentication, buyHardcoreQuestion);
router.get("/user/hardcore/buy-questions/:quizId", authentication, getBoughtQuestions);
router.get("/user/hardcore/all-bought-questions", authentication, getAllBoughtQuestions);



//******************************** privacy routes routes started from here ***************************** */
router.get("/user/privacy", privacys);
router.get("/user/countries", getAllCountries);

router.post("/user/contact", createContact);
router.get("/user/contacts", authentication, isAdminPanel, getAllContacts);
router.delete("/user/contact/:id", authentication, isAdminPanel, deleteContact);

//******************************** subscription routes routes started from here ***************************** */

router.post("/user/create-checkout-session", authentication, createCheckoutSession);
router.get("/subscription/active", authentication, getActiveSubscription);
router.get("/subscription/me", authentication, getMySubscription);
router.post("/subscription/cancel", authentication, cancelSubscription);
router.get("/subscription/invoices", authentication, getInvoices);
router.get("/subscription/portal", authentication, createBillingPortal);
router.get("/subscription/history", authentication, getSubscriptionHistory);
router.post("/subscription/upgrade-immediate", authentication, upgradeSubscriptionImmediate);
router.post("/subscription/upgrade-scheduled", authentication, upgradeSubscriptionScheduled);
router.post("/subscription/upgrade-down", authentication, downgradeSubscription);
router.get("/subscription/schedule-status", authentication, getScheduleStatus);
router.get("/subscription/payment-method", authentication, getSavedPaymentMethod);
router.post("/subscription/update-card", authentication, createUpdateCardSession);

//******************************** Market Place ends routes routes started from here ***************************** */

router.post("/user/createBundle", authentication, createBundle);
router.delete("/user/deleteBundle/:bundleId", authentication, deleteBundle);
// router.post("/user/completePurchase", authentication, completePurchase);
router.get("/user/getMyComicsForBundle", authentication, getMyComicsForBundle);
router.put("/user/updateBundle/:bundleId", authentication, updateBundle);
router.get("/user/comic-pdf/:comicId", authentication, downloadComicPdf);
router.get("/user/bundleDetails/:bundleId", getBundleDetails);
router.post("/user/publishBundle", authentication, publishBundle);
router.get("/user/getTeacherBundles", authentication, getTeacherBundles);
router.get("/user/mySales", authentication, getMySales);
router.get("/user/getMarketplace", getMarketplace);
router.post("/user/marketplace-status", authentication, getMarketplaceStatus);
router.get("/user/getMyPurchases", authentication, getMyPurchases);
router.get("/user/getTeacherSalesDashboard", authentication, getTeacherSalesDashboard);


router.post("/user/addToCart", authentication, addToCart);
router.delete("/user/cart/:bundleId", authentication, removeFromCart);
router.get("/user/cart", authentication, getCart);
router.post("/user/createCheckoutSessionforCart", authentication, createCheckoutSessionforCart);
router.get("/user/transactions", authentication, getTransactions);
router.get("/user/purchasedBundleDetails/:bundleId", authentication, getPurchasedBundleDetails);
router.get("/user/comic-reader/:comicId", authentication, getComicReader);
router.post("/teacher/create-stripe-account", authentication, createStripeAccount);
router.post("/teacher/onboard", authentication, createOnboardingLink);
router.get("/teacher/payout-status", authentication, getPayoutStatus);
router.post("/teacher/checkTeacherStripeStatus", authentication, checkTeacherStripeStatus);
router.get("/user/payment/status/:sessionId", authentication, getPaymentStatus);
router.get('/teacher/balance', authentication, getTeacherBalance);
router.get('/teacher/transfers/status', authentication, getTransferStatus);
router.get('/teacher/payouts', authentication, getTeacherPayouts);
router.get('/teacher/invoice/:transferId', authentication, getTeacherInvoice);
router.post("/teacher/stripe-dashboard", authentication, getStripeDashboardLink);


router.post("/user/bundle-thumbnail/generate", authentication, generateBundleThumbnail); // 1 credit
router.post("/user/bundle-thumbnail/upload", authentication, uploadBundleThumbnail); // free
router.get("/user/bundle-thumbnails", authentication, getMyBundleThumbnails);

router.post("/user/bundle/rate", authentication, rateBundle);
router.get("/user/bundle/rating/:bundleId", getBundleRatings);
router.get("/user/bundle/rating/:bundleId", getBundleRatings);


//******************************** coupon routes routes started from here ***************************** */

router.post("/teacher/create-founding-teacher-checkout", authentication, createFoundingTeacherCheckout);

router.get("/teacher/get-founding-teacher", authentication, getFoundingTeacher);
router.get("/teacher/get-founding-teacher-payment-details", authentication, getFoundingTeacherPayment);



//******************************** coupon routes routes started from here ***************************** */

router.post("/admin/coupon/create", authentication, isAdmin, createCoupon);

router.get("/admin/coupon/list", authentication, getCoupons); // Offers page (normal users) bhi use karta hai

router.get("/admin/coupon/details/:couponId", authentication, isAdmin, getCouponDetails);

router.put("/admin/coupon/update/:couponId", authentication, isAdmin, updateCoupon);

router.delete("/admin/coupon/delete/:couponId", authentication, isAdmin, deleteCoupon);


router.post("/admin/coupon-banner/create", authentication, isAdmin, createCouponBanner);

router.get("/admin/coupon-banner/list", authentication, isAdmin, getCouponBanners);

router.get("/admin/coupon-banner/details/:bannerId", authentication, isAdmin, getCouponBannerDetails);

router.put("/admin/coupon-banner/update/:bannerId", authentication, isAdmin, updateCouponBanner);

router.delete("/admin/coupon-banner/delete/:bannerId", authentication, isAdmin, deleteCouponBanner);
router.get("/coupon-banner/active", getActiveCouponBanner);

//******************************** subscription ends routes routes started from here ***************************** */

//******************************** Kridemy Library (free plan) ***************************** */

// Catalogue public hai (login ke bina browse)
router.get("/library/catalogue", getCatalogue);

router.get("/library/me", authentication, isLibraryUser, getMyLibrary);
router.get("/library/my-bundle-ids", authentication, isLibraryUser, getMyLibraryBundleIds);
router.get("/library/bundle/:bundleId", authentication, isLibraryUser, getLibraryBundle);
router.post("/library/borrow", authentication, isLibraryUser, borrowLibraryBundle);
router.get("/library/return-preview/:bundleId", authentication, isLibraryUser, getReturnPreview);
router.post("/library/return", authentication, isLibraryUser, returnBorrowed);
router.post("/library/replace", authentication, isLibraryUser, replaceBorrowed);

// Paid library plan ($4.99, Stripe). Webhook: routes/libraryWebhookRoutes.js
router.post("/library/subscribe", authentication, isLibraryUser, libraryBilling.startCheckout);
router.post("/library/subscription/confirm", authentication, isLibraryUser, libraryBilling.confirmCheckout);
router.post("/library/subscription/cancel", authentication, isLibraryUser, libraryBilling.cancelSubscription);
router.post("/library/subscription/resume", authentication, isLibraryUser, libraryBilling.resumeSubscription);
router.post("/library/subscription/keep-bundle", authentication, isLibraryUser, libraryBilling.setKeepBundle);
router.post("/library/subscription/update-card", authentication, isLibraryUser, libraryBilling.updateCard);
router.get("/library/subscription/history", authentication, isLibraryUser, libraryBilling.getBillingHistory);

// Admin
router.get("/admin/library/settings", authentication, isAdmin, libraryAdmin.getSettings);
router.put("/admin/library/settings", authentication, isAdmin, libraryAdmin.updateSettings);
router.get("/admin/library/overview", authentication, isAdmin, libraryAdmin.getOverview);
router.get("/admin/library/items", authentication, isAdmin, libraryAdmin.listItems);
router.get("/admin/library/candidates", authentication, isAdmin, libraryAdmin.listCandidates);
router.post("/admin/library/items", authentication, isAdmin, libraryAdmin.addItems);
router.put("/admin/library/items/:itemId", authentication, isAdmin, libraryAdmin.updateItem);
router.delete("/admin/library/items/:itemId", authentication, isAdmin, libraryAdmin.removeItem);
router.get("/admin/library/items/:itemId/borrowers", authentication, isAdmin, libraryAdmin.listBorrowers);

router.get("/user/credits", authentication, getMyCredits);
router.post("/user/credits/checkout", authentication, createCreditCheckout);
//******************************** subscription ends routes routes started from here ***************************** */

router.get("/users", async (req, res) => {
    res.send("just for test today 25-02-2026")
});





module.exports = router;
