var router = require('express').Router()
var User = require('../models/User.js')
var authThrottle = require('../lib/auth-throttle.js')

// Reset id lookups are counted per client and only refunded when they succeed,
// so a client cannot keep guessing reset ids or emails.
function throttleResetAttempts (req, res, next) {
  var retryAfter = authThrottle.attempt([
    [authThrottle.passwordReset.client, authThrottle.clientKey(req)]
  ])
  if (retryAfter) return authThrottle.sendTooManyAttempts(res, retryAfter)
  next()
}

function releaseResetAttempt (req) {
  authThrottle.passwordReset.client.release(authThrottle.clientKey(req))
}

router.get('/api/password-reset/:passwordResetId', throttleResetAttempts, function (req, res) {
  User.findOneByPasswordResetId(req.params.passwordResetId, function (err, user) {
    if (err) {
      console.error(err)
      return res.json({error: 'Problem querying user database'})
    }
    if (!user) {
      return res.json({})
    }
    releaseResetAttempt(req)
    return res.json({passwordResetId: req.params.passwordResetId})
  })
})

router.post('/api/password-reset/:passwordResetId', throttleResetAttempts, function (req, res) {
  User.findOneByPasswordResetId(req.params.passwordResetId, function (err, user) {
    if (err) {
      console.error(err)
      return res.json({error: 'Problem querying user database'})
    }
    if (!user) {
      return res.json({error: 'Password reset permissions not found'})
    }
    if (req.body.email !== user.email) {
      return res.json({error: 'Incorrect email address'})
    }
    releaseResetAttempt(req)
    if (req.body.password !== req.body.passwordConfirmation) {
      return res.json({error: 'Passwords do not match'})
    }
    user.password = req.body.password
    user.passwordResetId = ''
    user.save(function (err) {
      if (err) {
        console.error(err)
        return res.json({error: 'Error saving update to DB'})
      }
      return res.json({})
    })
  })
})

module.exports = router
