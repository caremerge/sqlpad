var nodemailer = require('nodemailer')
var config = require('./config.js')

// Absolute URL for a path that already includes baseUrl
exports.publicUrl = function publicUrl (path) {
  var port = (config.get('port') === 80 ? '' : ':' + config.get('port'))
  return config.get('publicUrl') + port + path
}

// Path of the signup page prefilled with a user's email and signup token
exports.signupPath = function signupPath (user) {
  return config.get('baseUrl') + '/signup?email=' + encodeURIComponent(user.email) +
    '&token=' + encodeURIComponent(user.signupToken)
}

exports.send = function sendEmail (mailOptions) {
  var smtpConfig = {
    host: config.get('smtpHost'),
    port: config.get('smtpPort'),
    secure: config.get('smtpSecure'),
    auth: {
      user: config.get('smtpUser'),
      pass: config.get('smtpPassword')
    },
    tls: {
      ciphers: 'SSLv3'
    }
  }
  var transporter = nodemailer.createTransport(smtpConfig)
  mailOptions.from = config.get('smtpFrom')
  transporter.sendMail(mailOptions, function (err, info) {
    if (config.get('debug')) console.log('sent email: ' + info)
    if (err) {
      return console.error(err)
    }
  })
}
