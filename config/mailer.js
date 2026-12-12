const nodemailer = require("nodemailer");

// Gmail credentials .env se aate hain (code me password kabhi mat likho)
// .env me add karo:  MAIL_USER=...   MAIL_PASS=<gmail app password>
if (!process.env.MAIL_USER || !process.env.MAIL_PASS) {
  console.warn("⚠️  MAIL_USER / MAIL_PASS .env me set nahi hain — emails nahi jayenge.");
}

let transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.MAIL_USER,
    pass: process.env.MAIL_PASS,
  },
});


module.exports = transporter
