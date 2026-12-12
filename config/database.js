

const mongoose = require('mongoose');
// mongoose.connect('mongodb://localhost:27017/comics');
mongoose.connect(process.env.MONGODB_URI); 

mongoose.connection.once('open', function () {
  console.log("database connected")
}).on('error', function (error) {
  console.log("error:" + error)
})


module.exports = mongoose;
