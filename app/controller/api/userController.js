const Users = require("../../models/User");
let validator = require("email-validator");
const jwt = require("jsonwebtoken")
var bcrypt = require('bcryptjs');
var crypto = require("crypto");
let mailer = require("../../../config/mailer");
const MOMENT = require('moment');
const { upload_files, deleteFiles } = require("../../../helper/helper");
const { generateOtp, isOtpExpired, issueOtp, consumeOtpAttempt, buildOtpEmail, MAX_OTP_ATTEMPTS } = require("../../../helper/otp");
const mongoose = require("mongoose");
const QuizSubmission = require("../../models/QuizSubmission");
const HardcoreQuizSubmission = require("../../models/HardcoreQuizSubmission");


const BASE_URL = process.env.BASE_URL;


const signupWithEmail = async (req, res) => {

    let { firstname = '', lastname = '', password = '', username = '', email = '', countryCode = '+1',
        mobileNumber = '', device_udid = '', device_type = '', userType = '' } = req.body


    if (firstname === '') {

        return res.send({ "error": true, 'status': 201, "message": "Firstname name is required.", "message_desc": "Full name is required." })

    }
    else if (lastname === '') {

        return res.send({ "error": true, 'status': 201, "message": "Lastname is required.", "message_desc": "Username is required" })

    }
    else if (username === '') {

        return res.send({ "error": true, 'status': 201, "message": "Username is required.", "message_desc": "Username is required" })

    }
    if (email === '') {

        return res.send({ "error": true, 'status': 201, "message": "Email is required.", "message_desc": "Email is required" })

    }
    else if (password === '') {

        return res.send({ "error": true, 'status': 201, "message": "Password is required.", "message_desc": "Password is required" })

    }


    if (email.trim() == '' || !validator.validate(req.body.email)) {

        return res.send({ "error": true, 'status': 201, "message": "Email is required and must be valid.", "message_desc": "Email is required and must be valid." })

    } else if (password == '') {

        return res.send({ "error": true, 'status': 201, "message": "Password is required.", "message_desc": "Password is required." })

    }


    email = email.trim().toLowerCase();

    try {


        // Check if email already exists
        let isExist = await Users.findOne({ email: email });

        if (isExist) {

            return res.send({ "error": true, 'status': 201, "message": "Account already exists. Please login.", "message_desc": "Account already exists. Please login." })

        }



        // Check if username already exists
        const isUsernameExist = await Users.findOne({ username });

        if (isUsernameExist) {

            return res.send({ "error": true, 'status': 201, "message": "Username already taken.", "message_desc": "Username already taken." });

        }

        var otp = generateOtp();

        var passwordHash = await bcrypt.hashSync(password, 12);

        var keys = crypto.randomBytes(20).toString('hex');

        const userSignup = new Users({
            firstname: firstname,
            lastname: lastname,
            username: username,
            email: email,
            password: passwordHash,
            reset_key: keys,
            otp: otp,
            otp_generated_at: Date.now(),
            otp_attempts: 0,
            otp_resend: 1,
            otp_window_at: Date.now(),
            countryCode: countryCode,
            mobileNumber: mobileNumber,
            device_type: device_type,
            device_udid: device_udid,
            userType: userType,
        });

        var isSaved = await userSignup.save();

        var userId = isSaved._id;



        await mailer.sendMail({
            from: '"Kridemy" <notifications@kridemy.com>',
            to: email,
            ...buildOtpEmail({ name: firstname, otp, purpose: "verify" })
        });



        if (isSaved) {

            const login_data = await Users.findOne({ "_id": userId }, { resend_blocked_at: 0, otp_resend: 0, is_verify: 0, otp: 0, otp_generated_at: 0, otp_verify_at: 0, otp_attempts: 0, otp_window_at: 0, updatedAt: 0 });

            // const token = jwt.sign({ login_data }, process.env.JWTKEY, {
            //     algorithm: "RS256",
            //     expiresIn: '30d',
            // })

            return res.send({ "error": false, 'status': 200, "message": "Signup successful! An OTP has been sent to your email for verification.", "message_desc": "Signup successful! An OTP has been sent to your email for verification.", "data": login_data })

            //return res.send({ "error": false, "message": "Signup successfull a verification link sent to your email.","message_desc":"Signup successfull.", "data": updatedData })

        } else {

            return res.send({ "error": true, 'status': 201, "message": "An error has occured.", "message_desc": "An error has occured." })
        }

    } catch (e) {

        return res.send({ "error": true, "message": "" + e, 'status': 201, "message_desc": "unhandled exception found" + e })
    }

}



const verify_otp = async (req, res) => {


    try {

        const { email = '', otp = '' } = req.body

        if (email == '' || !validator.validate(req.body.email)) {

            return res.send({ "error": true, 'status': 201, "message": "Email field is required and must be valid email.", "message_desc": "Email field is required and must be valid email." })

        }

        if (otp == '' || otp == 0) {

            return res.send({ "error": true, 'status': 201, "message": "Otp is required.", "message_desc": "Enter your otp which you have recieved in your mobile number." })

        }

        const data = await Users.findOne({ email }, { resend_blocked_at: 0 })


        if (data == null) {

            return res.send({ "error": true, 'status': 201, "message": "Email id not registered with us.", "message_desc": "The Email you provided is not registered with us." })
        }

        if (data.otp === 0) {

            return res.send({ "error": true, 'status': 201, "message": "No OTP found.", "message_desc": "No OTP found." })
        }

        if (isOtpExpired(data.otp_generated_at)) {

            return res.send({ "error": true, 'status': 201, "message": "OTP has been expired.", "message_desc": "OTP has expired. Please request a new OTP." })

        }

        // Compare se pehle attempt count karo (parallel requests se bypass na ho)
        const canTry = await consumeOtpAttempt(Users, data._id);

        if (!canTry) {

            return res.send({ "error": true, 'status': 201, "message": "Too many wrong attempts. Please request a new OTP.", "message_desc": `OTP blocked after ${MAX_OTP_ATTEMPTS} wrong attempts. Please request a new OTP.` })
        }

        if (String(data.otp) !== String(otp).trim()) {

            return res.send({ "error": true, 'status': 201, "message": "Invalid otp.", "message_desc": "OTP verifcation failled due to wrong otp provided." })
        }

        var reset_keys = crypto.randomBytes(20).toString('hex');

        // JWT me password hash / otp / reset_key nahi jaana chahiye (JWT koi bhi decode kar sakta hai)
        const login_data = data.toObject();
        for (const f of ["password", "plain_password", "otp", "otp_attempts", "otp_window_at", "otp_generated_at", "reset_key", "login_location"]) {
            delete login_data[f];
        }

        const token = jwt.sign({ login_data }, process.env.JWTKEY, {
            algorithm: "HS256",
            expiresIn: '180d',
        })



        const isupdated = await Users.updateMany({ email }, { $set: { otp: 0, reset_key: reset_keys, otp_generated_at: "", "otp_verify_at": Date.now(), "email_verified_at": Date.now(), "is_verify": 1, "otp_resend": 0, "otp_attempts": 0 } });
        const keys = await Users.findOne({ email }, { email_verified_at: 1, email: 1, username: 1, firstname: 1, lastname: 1, reset_key: 1 });

        keys._doc.is_emailVerified = keys.is_verify ? 1 : 0;
        keys._doc.token = token

        return res.send({ "error": false, 'status': 200, "message": "Otp verification successfull.", "message_desc": "OTP verification successfull.", "data": keys, reset_key: reset_keys })

    } catch (e) {

        return res.send({ "error": true, 'status': 201, "message": "Something went wrong.", "message_desc": "Unhandeled exception found" + e, "data": {} })
    }

}


const loginWithEmail = async (req, res) => {
    try {
        let { email = '', password = '', device_type = '' } = req.body;

        if (email.trim() === '' || !validator.validate(email)) {
            return res.send({
                error: true,
                status: 201,
                message: "Email field is required and must be valid email.",
                message_desc: "Email field is required and must be valid email."
            });
        }

        if (password === '' || password.length < 4) {
            return res.send({
                error: true,
                status: 201,
                message: "Password is required and must be four character.",
                message_desc: "Password is required and must be four character."
            });
        }

        email = email.toLowerCase();
        const isExist = await Users.findOne({ email });

        if (!isExist) {
            return res.send({
                error: true,
                status: 201,
                message: "Email not registered with us.",
                message_desc: "Email not registered with us."
            });
        }

        // Email verification
        if (isExist.is_verify == 0) {

            // Send limit cross ho gayi ho to naya OTP nahi bhejenge (purana valid ho to wahi chalega)
            const newOtp = await issueOtp(Users, isExist._id);

            if (newOtp) {
                await mailer.sendMail({
                    from: '"Kridemy" <notifications@kridemy.com>',
                    to: email,
                    ...buildOtpEmail({ name: isExist.firstname, otp: newOtp, purpose: "verify" })
                });
            }

            return res.send({
                error: true,
                status: 200,
                message: "Please verify your account (A verification link sent to your email).",
                message_desc: "Please verify your account (A verification link sent to your email).",
                data: {
                    _id: isExist._id,
                    firstname: isExist.firstname,
                    lastname: isExist.lastname,
                    username: isExist.username,
                    email: isExist.email,
                    token: isExist.token || "",
                    is_emailVerified: 0
                }
            });
        }

        const isPasswordMatched = bcrypt.compareSync(password, isExist.password);
        if (!isPasswordMatched) {
            return res.send({
                error: true,
                status: 201,
                message: "Check email or password.",
                message_desc: "Check email or password."
            });
        }

        await Users.updateOne({ email }, {
            $set: {
                device_type,
            }
        });

        const login_data = await Users.findOne({ email }, {
            password: 0,
            otp: 0,
            otp_attempts: 0,
            otp_window_at: 0,
            login_location: 0
        });

        // Generate token
        const token = jwt.sign({ login_data }, process.env.JWTKEY, {
            algorithm: "HS256",
            expiresIn: '180d',
        });

        login_data._doc.is_emailVerified = login_data.email_verified_at ? 1 : 0;
        login_data._doc.token = token;


        return res.send({
            error: false,
            status: 200,
            message: "Login Successfull.",
            message_desc: "Login Successfull.",
            data: login_data
        });

    } catch (e) {
        return res.send({
            error: true,
            status: 201,
            message: "Something went wrong.",
            message_desc: "Unhandled exception found: " + e
        });
    }
};


// old code only email
// const forgotPassword = async (req, res) => {
//     try {
//         const { email } = req.body;
//         if (!email) {
//             return res.status(400).json({ error: true, message: "Email is required" });
//         }

//         const user = await Users.findOne({ email });
//         if (!user) {
//             return res.status(404).json({ error: true, message: "Email not found" });
//         }

//         // generate 4 digit OTP
//         const otp = Math.floor(1000 + Math.random() * 9000);

//         user.otp = otp;
//         user.otp_expiry = Date.now() + 10 * 60 * 1000; // 10 min validity
//         await user.save();

//         await mailer.sendMail({
//             from: '"kridemy" <notifications@kridemy.com>',
//             to: email,
//             subject: "Password Reset OTP",
//             html: `Hello ${user.firstname}, <br/>Your OTP is <b>${otp}</b>. Valid for 10 minutes.`,
//         });

//         return res.json({ error: false, message: "OTP sent to email" });
//     } catch (err) {
//         return res.status(500).json({ error: true, message: err.message });
//     }
// };

const forgotPassword = async (req, res) => {
    try {
        const { email, username } = req.body;

        if (!email && !username) {
            return res.status(400).json({
                error: true,
                message: "Either email or username is required"
            });
        }

        let user;
        let searchCriteria = {};

        if (email) {
            searchCriteria = { email };
        } else if (username) {
            searchCriteria = { username };
        }

        user = await Users.findOne(searchCriteria);

        if (!user) {
            return res.status(404).json({
                error: true,
                message: email ? "Email not found" : "Username not found"
            });
        }

        // Username wale students ka email aksar khali hota hai
        if (!user.email) {
            return res.status(400).json({
                error: true,
                message: "No email is linked to this account. Please contact your teacher or support."
            });
        }

        // generate 4 digit OTP (send limit ke saath)
        const otp = await issueOtp(Users, user._id);

        if (!otp) {
            return res.status(429).json({
                error: true,
                message: "Too many OTP requests. Please try again later."
            });
        }

        // Send OTP to user's email
        await mailer.sendMail({
            from: '"Kridemy" <notifications@kridemy.com>',
            to: user.email, // Always send to the user's registered email
            ...buildOtpEmail({ name: user.firstname, otp, purpose: "reset" })
        });

        return res.json({
            error: false,
            message: "OTP sent to registered email",
            email: user.email // Return email for reference
        });
    } catch (err) {
        return res.status(500).json({ error: true, message: err.message });
    }
};


const resendOtp = async (req, res) => {

    const { email = '' } = req.body

    try {


        if (email == '') {

            return res.send({ "error": true, 'status': 201, "message": "Email field is required.", "message_desc": "Please provide registered email" })

        }

        const data = await Users.findOne({ email })

        if (!data) {

            return res.send({ "error": true, 'status': 201, "message": "Email not exist.", "message_desc": "email you provided is not exist" })
        }

        if (data.otp === 0) {

            return res.send({ "error": true, 'status': 201, "message": "We are unable to send otp.", "message_desc": "Look like you haven't generated any otp" })
        }

        // Har resend par naya OTP (purana expire ho chuka ho sakta hai), send limit ke saath
        const newOtp = await issueOtp(Users, data._id);

        if (!newOtp) {

            await Users.updateOne({ _id: data._id }, { $set: { resend_blocked_at: Date.now() } })

            return res.send({ "error": true, 'status': 201, "message": "Look like you are not able to recieve OTP please try after sometime.", "message_desc": "Please try after sometime" })
        }

        await mailer.sendMail({
            from: '"Kridemy" <notifications@kridemy.com>',
            to: email,
            ...buildOtpEmail({ name: data.firstname, otp: newOtp, purpose: data.is_verify == 1 ? "reset" : "verify" })
        });

        const response = await Users.findOne({ _id: data._id }, { email: 1 })
        return res.send({ "error": false, 'status': 200, "message": "Otp resend successfull..", "message_desc": "Otp resend successfull to your email:" + data.email, "data": response })

    } catch (e) {

        return res.send({ "error": true, 'status': 201, "message": " " + e, "message_desc": "Unhandeled exception found" + e })
    }

}


const resetPassword = async (req, res) => {
    try {
        const { reset_key, password } = req.body;
        // Sirf string allow — object ({"$ne": null}) bhej kar NoSQL injection na ho
        if (typeof reset_key !== "string" || typeof password !== "string" || !reset_key.trim() || !password) {
            return res.status(400).json({ error: true, message: "Reset key & password required" });
        }

        const user = await Users.findOne({ reset_key });
        if (!user) return res.status(400).json({ error: true, message: "Invalid reset key" });

        const hashed = await bcrypt.hash(password, 12);
        user.password = hashed;
        user.reset_key = null;
        await user.save();

        return res.json({ error: false, message: "Password reset successful" });
    } catch (err) {
        return res.status(500).json({ error: true, message: err.message });
    }
};


const submitPassword = async (req, res) => {


    const { token = '' } = req.body

    // Sirf string allow (NoSQL injection se bachav)
    if (typeof token !== 'string' || token.trim() == '' || typeof req.body.password !== 'string') {

        return res.send({ "error": true, 'status': 201, "message": "Reset key is required.", "message_desc": "Reset key is required." })

    }


    if (typeof req.body.password == 'undefined' || req.body.password.length < 4) {

        return res.send({ "error": true, 'status': 201, "message": "Password is required and must be four character.", "message_desc": "Password is required and must be four character" })

    }

    const isKeyExist = await Users.findOne({ reset_key: token })

    if (!isKeyExist) {

        return res.send({ "error": true, 'status': 201, "message": "Invalid reset key.", "message_desc": "Invalid reset key." })

    }


    var password = req.body.password.trim();
    var key = token.trim();


    var passwordHash = await bcrypt.hashSync(password, 12)

    const isupdated = await Users.updateOne({ reset_key: key }, { $set: { password: passwordHash, reset_key: '' } });

    if (isupdated) {

        res.redirect('/web/forgotPage?changed=1');
        // return res.send({ "error": false, 'status':200, "message": "Password reset successfull.", "message_desc": "Password reset successfull." })
    } else {

        res.redirect('/web/forgotPage?changed=""');
        //  return res.send({ "error": true, 'status':201, "message": "An error has occured.", "message_desc": "An error has occured." })
    }

}

const test = async (req, res) => {
    try {
        if (!req.files || !req.files.profile_image) {
            return res.status(400).send({
                error: true,
                message: "No file uploaded"
            });
        }

        const image = req.files.profile_image;

        // Validate type
        const allowedMimes = [
            "image/gif",
            "image/jpeg",
            "image/jpg",
            "image/png",
            // "image/svg+xml" hata diya — SVG me script ho sakta hai (XSS)
            "image/webp"
        ];
        if (!allowedMimes.includes(image.mimetype)) {
            return res.status(400).send({
                error: true,
                message: "Invalid image type"
            });
        }

        // Validate size (2MB limit)
        let imageSize = image.size / 1024; // kb
        if (imageSize > 2048) {
            return res.status(400).send({
                error: true,
                message: "Image size cannot be greater than 2 MB"
            });
        }

        // ✅ Upload to S3
        let imageUrl = await upload_files("profile-images", image);

        return res.status(200).send({
            error: false,
            message: "Upload successful",
            url: imageUrl
        });
    } catch (error) {
        console.error("Upload error:", error);
        return res.status(500).send({
            error: true,
            message: "Internal server error",
            details: error.message
        });
    }
};


const privacys = (req, res) => {

    try {
        res.render("privacy", {
            title: "Privacy Policy",
            // logo: "/images/logo.png",
            description: "This is our Privacy Policy page."
        });
    } catch (e) {
        return res.send({ "error": true, "message": "Something went wrong." + e, "message_desc": "Something went wrong." })
    }
}


const updatePic = async (req, res) => {
    try {
        const user = req.user.login_data;
        const userId = user._id;

        if (!req.files || !req.files.profile_pic) {
            return res.send({
                error: true,
                status: 201,
                message: "No image selected",
                message_desc: "No image selected."
            });
        }

        const image = req.files.profile_pic;

        // ✅ Allowed mime types
        const allowedMimes = [
            "image/gif",
            "image/jpeg",
            "image/jpg",
            "image/png",
            // "image/svg+xml" hata diya — SVG me script ho sakta hai (XSS)
            "image/webp"
        ];
        if (!allowedMimes.includes(image.mimetype)) {
            return res.send({
                error: true,
                status: 201,
                message: "Invalid image type.",
                message_desc: "Allowed only gif, jpeg, png, webp."
            });
        }

        // ✅ Size validation (2 MB)
        let imageSize = image.size / 1024;
        if (imageSize > 2048) {
            return res.send({
                error: true,
                status: 201,
                message: "Profile image size cannot be greater than 2 MB.",
                message_desc: "Profile image size cannot be greater than 2 MB."
            });
        }

        // ✅ Get existing image
        const getImage = await Users.findOne({ _id: userId }, { profile_pic: 1 });

        // ✅ Upload new image
        const imageUrl = await upload_files("profile-images", image);

        // ✅ Delete old image from S3 if exists
        if (getImage && getImage.profile_pic) {
            try {
                const oldKey = getImage.profile_pic.split("/").pop(); // safer
                await deleteFiles("profile-images", oldKey);
            } catch (err) {
                console.warn("Old image delete failed:", err.message);
            }
        }

        // ✅ Update DB
        const updated = await Users.updateOne(
            { _id: new mongoose.Types.ObjectId(userId) },
            { profile_pic: imageUrl }
        );

        if (updated.modifiedCount > 0) {
            return res.send({
                error: false,
                status: 200,
                message: "Profile image updated successfully.",
                profile_pic: imageUrl
            });
        } else {
            return res.send({
                error: true,
                status: 201,
                message: "An error has occurred.",
                message_desc: "An error has occurred."
            });
        }
    } catch (e) {
        return res.send({
            error: true,
            message: "Something went wrong: " + e
        });
    }
};

const deletePic = async (req, res) => {
    try {
        const user = req.user.login_data;
        const userId = user._id;

        // Check existing image
        const getUser = await Users.findOne(
            { _id: new mongoose.Types.ObjectId(userId) },
            { profile_pic: 1 }
        );

        if (!getUser || !getUser.profile_pic) {
            return res.send({
                error: true,
                status: 201,
                message: "No profile image found.",
                message_desc: "Profile image not set."
            });
        }

        // Extract key and delete from S3
        const oldKey = getUser.profile_pic.split("/").pop();
        try {
            await deleteFiles("profile-images", oldKey);
        } catch (err) {
            console.warn("S3 delete failed:", err.message);
        }

        // Update DB (set profile_pic = "")
        const updated = await Users.updateOne(
            { _id: new mongoose.Types.ObjectId(userId) },
            { profile_pic: "" }
        );

        if (updated.modifiedCount > 0) {
            return res.send({
                error: false,
                status: 200,
                message: "Profile image deleted successfully.",
                profile_pic: ""
            });
        } else {
            return res.send({
                error: true,
                status: 201,
                message: "An error has occurred.",
                message_desc: "Failed to delete profile image."
            });
        }
    } catch (e) {
        return res.send({
            error: true,
            status: 500,
            message: "Something went wrong: " + e
        });
    }
};


const BACKGROUND_FOLDER = "background-images";
const BACKGROUND_MAX_KB = 5120; // 5 MB (cover image badi hoti hai)
const BIO_MAX_LENGTH = 500;

const updateBackgroundImage = async (req, res) => {
    try {
        const userId = req.user.login_data._id;

        if (!req.files || !req.files.background_image) {
            return res.send({
                error: true,
                status: 201,
                message: "No image selected",
                message_desc: "No image selected."
            });
        }

        const image = req.files.background_image;

        // ✅ Allowed mime types
        const allowedMimes = ["image/gif", "image/jpeg", "image/jpg", "image/png", "image/webp"];
        if (!allowedMimes.includes(image.mimetype)) {
            return res.send({
                error: true,
                status: 201,
                message: "Invalid image type.",
                message_desc: "Allowed only gif, jpeg, png, webp."
            });
        }

        // ✅ Size validation (5 MB)
        if (image.size / 1024 > BACKGROUND_MAX_KB) {
            return res.send({
                error: true,
                status: 201,
                message: "Background image size cannot be greater than 5 MB.",
                message_desc: "Background image size cannot be greater than 5 MB."
            });
        }

        const getImage = await Users.findOne({ _id: userId }, { background_image: 1 });

        const imageUrl = await upload_files(BACKGROUND_FOLDER, image);

        if (!imageUrl || !imageUrl.startsWith("http")) {
            return res.send({
                error: true,
                status: 201,
                message: "Image upload failed. Please try again.",
                message_desc: String(imageUrl)
            });
        }

        // ✅ Delete old image from S3 if exists
        if (getImage && getImage.background_image) {
            try {
                const oldKey = decodeURIComponent(getImage.background_image.split("/").pop());
                await deleteFiles(BACKGROUND_FOLDER, oldKey);
            } catch (err) {
                console.warn("Old background image delete failed:", err.message);
            }
        }

        await Users.updateOne({ _id: userId }, { $set: { background_image: imageUrl } });

        return res.send({
            error: false,
            status: 200,
            message: "Background image updated successfully.",
            background_image: imageUrl
        });
    } catch (e) {
        return res.send({
            error: true,
            status: 500,
            message: "Something went wrong: " + e
        });
    }
};

const deleteBackgroundImage = async (req, res) => {
    try {
        const userId = req.user.login_data._id;

        const getUser = await Users.findOne({ _id: userId }, { background_image: 1 });

        if (!getUser || !getUser.background_image) {
            return res.send({
                error: true,
                status: 201,
                message: "No background image found.",
                message_desc: "Background image not set."
            });
        }

        try {
            const oldKey = decodeURIComponent(getUser.background_image.split("/").pop());
            await deleteFiles(BACKGROUND_FOLDER, oldKey);
        } catch (err) {
            console.warn("S3 delete failed:", err.message);
        }

        await Users.updateOne({ _id: userId }, { $set: { background_image: "" } });

        return res.send({
            error: false,
            status: 200,
            message: "Background image deleted successfully.",
            background_image: ""
        });
    } catch (e) {
        return res.send({
            error: true,
            status: 500,
            message: "Something went wrong: " + e
        });
    }
};

const updateBio = async (req, res) => {
    try {
        const userId = req.user.login_data._id;
        const { bio } = req.body;

        if (typeof bio !== "string") {
            return res.send({
                error: true,
                status: 201,
                message: "Bio is required.",
                message_desc: "Bio must be a text value."
            });
        }

        const cleanBio = bio.trim();

        if (cleanBio.length > BIO_MAX_LENGTH) {
            return res.send({
                error: true,
                status: 201,
                message: `Bio cannot be longer than ${BIO_MAX_LENGTH} characters.`,
                message_desc: `Bio cannot be longer than ${BIO_MAX_LENGTH} characters.`
            });
        }

        // Empty bio bhejoge to bio clear ho jayega
        await Users.updateOne({ _id: userId }, { $set: { bio: cleanBio } });

        return res.send({
            error: false,
            status: 200,
            message: cleanBio ? "Bio updated successfully." : "Bio removed successfully.",
            bio: cleanBio
        });
    } catch (e) {
        return res.send({
            error: true,
            status: 500,
            message: "Something went wrong: " + e
        });
    }
};



const changePassword = async (req, res) => {


    try {

        const { old_password = '', password = '' } = req.body
        const userId = req.user.login_data._id;
        const email = req.user.login_data.email;

        if (old_password == '') {

            return res.send({ "error": true, 'status': 201, "message": "Old password is required.", "message_desc": "Old password is required." })

        }

        if (password == '') {

            return res.send({ "error": true, 'status': 201, "message": "Password is required.", "message_desc": "Password is required." })

        }


        const data = await Users.findOne({ "_id": userId })

        if (!data) {
            return res.send({ "error": true, 'status': 201, "message": "Email not register with us.", "message_desc": "Email not register with us." })
        }

        if (data.length < 1) {
            return res.send({ "error": true, 'status': 201, "message": "Email not register with us.", "message_desc": "Email not register with us." })
        }

        const isCorrect = await bcrypt.compare(old_password, data.password)
        const isSamePassword = await bcrypt.compare(password, data.password)

        if (!isCorrect) {
            return res.send({ "error": true, 'status': 201, "message": "Incorrect old password.", "message_desc": "Incorrect old password." })
        }

        if (isSamePassword) {
            return res.send({ "error": true, 'status': 201, "message": "New password can not be same as old password.", "message_desc": "New password can not be same as old password." })
        }

        var passwordHash = await bcrypt.hashSync(password, 12)

        const isupdated = await Users.updateOne({ email }, { $set: { password: passwordHash } });


        if (isupdated) {
            return res.send({ "error": false, 'status': 200, "message": "Password changed successfully.", "message_desc": "Password changed successfully." })
        } else {
            return res.send({ "error": true, 'status': 201, "message": "An error has occured.", "message_desc": "An error has occured." })
        }

    } catch (e) {

        return res.send({ "error": true, 'status': 201, "message": "Something went wrong." + e, "message_desc": "Something went wrong." })
    }

}


const COINS_PER_GEM = 1800;
const getGemsFromCoins = (coins) => Math.floor(coins / COINS_PER_GEM);


const profileDetails = async (req, res) => {
    try {
        const userId = req.user.login_data._id;

        // 1️⃣ Fetch user
        const user = await Users.findById(userId).lean();
        if (!user) {
            return res.status(404).json({
                error: true,
                status: 404,
                message: "User not found",
                message_desc: "No user found with this ID",
                data: {},
            });
        }

        // 🧠 0️⃣ Ad logic (1 every 10 min, max 3/day)
        const now = new Date();
        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);

        const adLogs = user.adLogs || [];
        const todaysAds = adLogs.filter((time) => new Date(time) >= todayStart);
        const adsShownToday = todaysAds.length;

        let canShowAd = true;
        let nextAdAvailableAt = null;

        if (adsShownToday >= 3) {
            canShowAd = false;
        } else if (todaysAds.length > 0) {
            const lastAdTime = new Date(todaysAds[todaysAds.length - 1]);
            const diffMinutes = (now - lastAdTime) / (1000 * 60);
            if (diffMinutes < 10) {
                canShowAd = false;
                nextAdAvailableAt = new Date(lastAdTime.getTime() + 10 * 60 * 1000);
            }
        }

        // 2️⃣ Total unique quizzes attempted
        const quizzesTaken = await QuizSubmission.aggregate([
            { $match: { userId: new mongoose.Types.ObjectId(userId) } },
            { $group: { _id: "$quizId" } },
        ]);
        const totalQuizzesPlayed = quizzesTaken.length;

        // 3️⃣ Total unique comics completed
        const comicsCompleted = await QuizSubmission.aggregate([
            { $match: { userId: new mongoose.Types.ObjectId(userId) } },
            {
                $lookup: {
                    from: "quizzes",
                    localField: "quizId",
                    foreignField: "_id",
                    as: "quizData",
                },
            },
            { $unwind: "$quizData" },
            { $group: { _id: "$quizData.comicId" } },
        ]);
        const topicsCompleted = comicsCompleted.length;

        // 4️⃣ Compute correct answers, accuracy, avg time, highest streak
        const submissions = await QuizSubmission.find({ userId }).lean();
        let correctAnswers = 0;
        let totalQuestions = 0;
        let totalTime = 0;
        let highestStreak = 0;

        submissions.forEach((sub) => {
            let streak = 0;
            sub.answers.forEach((ans) => {
                totalQuestions++;
                if (ans.timeTaken) totalTime += ans.timeTaken;
                if (ans.isCorrect) {
                    correctAnswers++;
                    streak++;
                    if (streak > highestStreak) highestStreak = streak;
                } else {
                    streak = 0;
                }
            });
        });

        const accuracyRate =
            totalQuestions > 0 ? ((correctAnswers / totalQuestions) * 100).toFixed(1) : 0;
        const avgResponseTime =
            totalQuestions > 0 ? (totalTime / totalQuestions).toFixed(1) : 0;

        // 5️⃣ Hardcore stats
        const hardcoreAttempts = await HardcoreQuizSubmission.countDocuments({ userId });
        const hardcoreSubs = await HardcoreQuizSubmission.find({ userId }).lean();
        let doubleOrNothingWins = 0;
        let totalHardcoreRounds = 0;

        hardcoreSubs.forEach((sub) => {
            totalHardcoreRounds++;
            if (sub.coinsEarned > 0) doubleOrNothingWins++;
        });

        const doubleOrNothingSuccessRate =
            totalHardcoreRounds > 0
                ? ((doubleOrNothingWins / totalHardcoreRounds) * 100).toFixed(1)
                : 0;

        // 6️⃣ Toughest Question Beaten
        const toughest = await HardcoreQuizSubmission.aggregate([
            { $match: { userId: new mongoose.Types.ObjectId(userId) } },
            { $unwind: "$answers" },
            { $match: { "answers.isCorrect": true } },
            {
                $lookup: {
                    from: "hardcorequizquestions",
                    localField: "answers.questionId",
                    foreignField: "_id",
                    as: "questionData",
                },
            },
            { $unwind: "$questionData" },
            { $sort: { "questionData.difficulty": -1 } },
            { $limit: 1 },
            { $project: { "questionData.difficulty": 1 } },
        ]);

        const toughestQuestionBeaten =
            toughest.length > 0 ? toughest[0].questionData.difficulty : "N/A";

        // 7️⃣ Live gems
        const liveGems = user.gems;

        // 8️⃣ My Stats
        const myStats = {
            total_quizzes_played: totalQuizzesPlayed,
            correct_answers: correctAnswers,
            accuracy_rate: Number(accuracyRate),
            average_response_time: Number(avgResponseTime),
            highest_streak: highestStreak,
            topics_completed: topicsCompleted,
            campaign_levels_unlocked: topicsCompleted,
            hardcore_mode_attempts: hardcoreAttempts,
            double_or_nothing_success_rate: Number(doubleOrNothingSuccessRate),
            toughest_question_beaten: toughestQuestionBeaten,
            best_performance: `${accuracyRate}% accuracy, ${highestStreak} streak`,
        };

        // 9️⃣ My Cards
        const myCards = {
            hint: user.powerCards?.hint || 0,
            timeExtend: user.powerCards?.timeExtend || 0,
            reduceOptions: user.powerCards?.reduceOptions || 0,
            changeQuestion: user.powerCards?.changeQuestion || 0,
        };

        // 🔟 Final Response
        const profile = {
            _id: user._id,
            username: user.username,
            email: user.email,
            email_verified_at: user.email_verified_at || null,
            profile_pic: user.profile_pic || "",
            background_image: user.background_image || "",
            bio: user.bio || "",
            created_at: user.createdAt,
            updated_at: user.updatedAt,

            // 📊 Basic stats
            total_quizzes_taken: totalQuizzesPlayed,
            number_of_comics_completed: topicsCompleted,

            // 🪙 Wallet
            coins: user.coins,
            exp: user.exp,
            gems: liveGems,

            // 📈 Totals
            total_coins_earned: user.coins,
            total_exp_earned: user.exp,
            total_gems_earned: liveGems,

            // 📊 My Stats (nested)
            myStats,

            // 🎴 My Power Cards
            my_cards: myCards,

            // 🆕 Ad Info
            adInfo: {
                canShowAd,
                adsShownToday,
                nextAdAvailableAt,
            },
        };

        return res.status(200).json({
            error: false,
            status: 200,
            message: "Profile fetched successfully",
            data: profile,
        });
    } catch (error) {
        console.error("❌ Profile Details Error:", error);
        return res.status(500).json({
            error: true,
            status: 500,
            message: "Something went wrong.",
            message_desc: "Unhandled exception: " + error.message,
            data: {},
        });
    }
};


const deleteAccount = async (req, res) => {
    try {
        const userId = req.user.login_data._id;


        const user = await Users.findOne(
            { _id: new mongoose.Types.ObjectId(userId) },
            { profile_pic: 1 }
        );

        if (!user) {
            return res.send({
                error: true,
                status: 404,
                message: "User not found.",
                message_desc: "No account exists with this ID."
            });
        }


        if (user.profile_pic) {
            try {
                const oldKey = user.profile_pic.split("/").pop();
                await deleteFiles("profile-images", oldKey);
            } catch (err) {
                console.warn("S3 delete failed:", err.message);
            }
        }


        await Users.deleteOne({ _id: new mongoose.Types.ObjectId(userId) });

        return res.send({
            error: false,
            status: 200,
            message: "Account deleted successfully.",
            message_desc: "User account has been permanently deleted."
        });
    } catch (e) {
        return res.send({
            error: true,
            status: 500,
            message: "Something went wrong.",
            message_desc: "Unhandled exception: " + e
        });
    }
};



const addCoins = async (req, res) => {
    try {
        const userId = req.user?.login_data?._id; // safely extract user ID

        if (!userId) {
            return res.status(401).json({ success: false, message: 'Not authenticated' });
        }

        // 🔒 Limit: din me max COINS_MAX_PER_DAY baar, aur do calls ke beech COINS_COOLDOWN_MS ka gap
        const COINS_MAX_PER_DAY = 10;
        const COINS_COOLDOWN_MS = 60 * 1000;

        const now = new Date();
        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);

        // Purane din ke logs hatao
        await Users.updateOne({ _id: userId }, { $pull: { coinLogs: { $lt: todayStart } } });

        // Atomic: limit/cooldown ki condition filter me hai, parallel requests se bypass nahi hoga
        const updatedUser = await Users.findOneAndUpdate(
            {
                _id: userId,
                [`coinLogs.${COINS_MAX_PER_DAY - 1}`]: { $exists: false },
                coinLogs: { $not: { $elemMatch: { $gte: new Date(now.getTime() - COINS_COOLDOWN_MS) } } }
            },
            { $inc: { coins: 2000 }, $push: { coinLogs: now } },
            { new: true, runValidators: true }
        ).select('-password -plain_password -coinLogs');

        if (!updatedUser) {
            const exists = await Users.exists({ _id: userId });
            if (!exists) {
                return res.status(404).json({ success: false, message: 'User not found' });
            }
            return res.status(429).json({
                success: false,
                message: `Coin reward limit reached. Max ${COINS_MAX_PER_DAY} per day, 1 per minute.`
            });
        }

        return res.json({
            success: true,
            message: 'Coins increased by 2000',
            user: updatedUser
        });

    } catch (err) {
        console.error('Error increasing coins:', err);
        return res.status(500).json({
            success: false,
            message: 'Server error',
            error: err.message
        });
    }
};


const addGems = async (req, res) => {
    try {
        const userId = req.user?.login_data?._id;

        if (!userId) {
            return res.status(401).json({ success: false, message: 'Not authenticated' });
        }

        const user = await Users.findById(userId);
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }

        const now = new Date();
        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);

        // 🧠 Filter ad logs for today only
        let adLogs = user.adLogs || [];
        adLogs = adLogs.filter((time) => new Date(time) >= todayStart);

        // 🔹 1️⃣ Check max ads/day
        if (adLogs.length >= 3) {
            return res.status(400).json({
                success: false,
                message: "Daily ad limit reached (max 3 ads per day).",
                adsShownToday: adLogs.length,
            });
        }

        // 🔹 2️⃣ Check 10-minute cooldown
        if (adLogs.length > 0) {
            const lastAdTime = new Date(adLogs[adLogs.length - 1]);
            const diffMinutes = (now - lastAdTime) / (1000 * 60);

            if (diffMinutes < 10) {
                const nextAdTime = new Date(lastAdTime.getTime() + 10 * 60 * 1000);
                return res.status(400).json({
                    success: false,
                    message: `Please wait ${Math.ceil(10 - diffMinutes)} more minute(s) before next ad.`,
                    nextAdAvailableAt: nextAdTime,
                    adsShownToday: adLogs.length,
                });
            }
        }

        // ✅ 3️⃣ Give gems + Log this ad
        adLogs.push(now);

        // Atomic $inc: parallel wallet updates (buy-gems etc.) overwrite nahi honge
        const updatedUser = await Users.findByIdAndUpdate(
            userId,
            { $inc: { gems: 2 }, $set: { adLogs } },
            { new: true }
        );
        if (!updatedUser) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }

        return res.json({
            success: true,
            message: "Gems increased by 2 (Ad viewed successfully).",
            gems: updatedUser.gems,
            adsShownToday: adLogs.length,
            nextAdAvailableAt: new Date(now.getTime() + 10 * 60 * 1000),
        });
    } catch (err) {
        console.error("Error increasing gems:", err);
        return res.status(500).json({
            success: false,
            message: "Server error",
            error: err.message,
        });
    }
};


module.exports = {
    signupWithEmail, loginWithEmail, verify_otp, forgotPassword, resendOtp, resetPassword, submitPassword, test, privacys,
    updatePic, profileDetails, deletePic, deleteAccount, addCoins, addGems, changePassword,
    updateBackgroundImage, deleteBackgroundImage, updateBio
}