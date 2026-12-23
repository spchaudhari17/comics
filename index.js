const express = require('express');
require('dotenv').config()
const router = require('./routes/api.js');
const stripeWebhookRoutes = require('./routes/stripeWebhookRoutes.js');
const cors = require('cors');
bodyParser = require("body-parser");
const fs = require("fs");
const path = require("path");
const fileUpload = require("express-fileupload");
const connectToDatabase = require('./config/database.js');
const app = express();
const helmet = require("helmet");
const { mongoSanitize } = require("./app/middileware/sanitize.js");

// Security headers. CSP band (hbs pages me inline script), CORP cross-origin (comics images doosre domain pe load hoti hain)
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: "cross-origin" },
  crossOriginEmbedderPolicy: false,
}));
app.disable("x-powered-by");
const webhookRoutes = require("./app/controller/api/webhook.js");
const foundingTeacherwebhookRoutes = require("./app/controller/api/foundingTeacherWebhook.js");
const editCreditsWebhookRoutes = require("./app/controller/api/editCreditsWebhook.js");


const allowedOrigins = ['http://localhost:3000', 'http://51.21.194.3', 'http://16.171.146.122', 'http://kridemy.com', 'https://kridemy.com', 'https://www.kridemy.com', 'https://api.kridemy.com'];

if (process.env.NODE_ENV === "development") {
  app.use(cors({
    origin: function (origin, callback) {
      if (!origin) return callback(null, true);
      if (allowedOrigins.indexOf(origin) === -1) {
        return callback(new Error("CORS not allowed"), false);
      }
      return callback(null, true);
    },
    credentials: true
  }));
}




const templatePath = path.join(__dirname, "views");

app.set('view engine', 'hbs');

app.set("views", templatePath);
var corsOptions = {
  origin: '*'
}

app.get('/', (req, res) => {
  console.log("triggered====> :)")
  res.send('Hello from Node.js!');
});


app.use(express.static(path.join(__dirname, 'public')));


// app.use("/comics", cors(corsOptions), express.static(path.join(__dirname, "comics")));
app.use(
  "/comics",
  (req, res, next) => {
    res.header("Access-Control-Allow-Origin", "*");
    res.header("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.header("Access-Control-Allow-Headers", "Content-Type");
    next();
  },
  express.static(path.join(__dirname, "public", "comics"))
);


app.use("/api", webhookRoutes);
app.use("/api", foundingTeacherwebhookRoutes);
app.use("/api", editCreditsWebhookRoutes);
app.use("/api", stripeWebhookRoutes);
// Kridemy Library ($4.99) webhook - raw body, isliye yahan (bodyParser se pehle)
app.use("/api", require("./routes/libraryWebhookRoutes.js"));


// app.use(cors(corsOptions));
app.use(bodyParser.urlencoded({ extended: true }))
app.use(bodyParser.json())
// app.use(fileUpload());
app.use(fileUpload({
  limits: { fileSize: 50 * 1024 * 1024 }, //  50MB allowed
}));
// NoSQL injection se bachav: body me "$" wali keys hatao (webhooks upar mount hain, unpe asar nahi).
// fileUpload ke BAAD — taaki multipart/form-data ki body bhi saaf ho.
app.use(mongoSanitize);


app.use("/api", router)

const PORT = process.env.PORT || 5000;
const server = app.listen(PORT, () => console.log(`Server running on port ${PORT}`));


server.timeout = 1800000; // 30 mins







