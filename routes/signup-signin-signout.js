var passport = require('passport')
var router = require('express').Router()
var config = require('../lib/config.js')
var checkWhitelist = require('../lib/check-whitelist')
var email = require('../lib/email.js')
var User = require('../models/User.js')

// NOTE: getting config here during module init is okay
// since these configs are set via env or cli
const DISABLE_USERPASS_AUTH = config.get('disableUserpassAuth')
const WHITELIST_SIGNUP_TOKEN_TTL = 1000 * 60 * 60 * 24

/*    Sign Up
============================================================================= */

function adminRegistrationOpen (req, res, next) {
  User.adminRegistrationOpen(function (err, open) {
    res.locals.adminRegistrationOpen = open
    next(err)
  })
}

// Whitelisted domains do not prove the caller controls the address,
// so the account is only usable once the emailed signup link is opened.
function sendWhitelistSignupEmail (user, emailAddress, res) {
  if (!config.smtpConfigured()) {
    return res.json({error: 'Email must be configured to sign up with a whitelisted domain'})
  }
  if (!user) {
    user = new User({email: emailAddress, role: 'editor'})
  }
  if (!user.signupToken || user.signupTokenExpired()) {
    user.issueSignupToken(WHITELIST_SIGNUP_TOKEN_TTL)
  }
  user.save(function (err, savedUser) {
    if (err) {
      console.error(err)
      return res.json({error: 'Error saving new user to DB'})
    }
    var signupUrl = email.publicUrl(email.signupPath(savedUser))
    email.send({
      to: savedUser.email,
      subject: 'Finish signing up for SQLPad',
      text: 'Hello! \n\nTo finish signing up for SQLPad, visit ' + signupUrl + '.',
      html: '<p>Hello!</p> <p>To finish signing up for SQLPad, visit <a href="' + signupUrl + '">' + signupUrl + '</a>.</p>'
    })
    return res.json({signupEmailSent: true})
  })
}

/*  Some routes should only exist if userpath auth is enabled
============================================================================= */
if (!DISABLE_USERPASS_AUTH) {
  router.post('/api/signup', adminRegistrationOpen, function (req, res) {
    var emailAddress = req.body.email
    var password = req.body.password
    var signupToken = req.body.signupToken
    if (typeof emailAddress !== 'string' || !emailAddress) {
      return res.json({error: 'Email address must be provided'})
    }
    if (typeof password !== 'string' || !password) {
      return res.json({error: 'Password must be provided'})
    }
    if (password !== req.body.passwordConfirmation) {
      return res.json({error: 'Passwords do not match'})
    }
    User.findOneByEmail(emailAddress, function (err, user) {
      if (err) {
        console.error(err)
        return res.json({error: 'Error looking up user by email'})
      }
      if (user && user.passhash) {
        return res.json({error: 'User already signed up'})
      }
      // Users that exist before signup (invited, seeded admin, pending whitelist signup)
      // may only set their first password with the signup link sent to them
      if (user && signupToken) {
        return User.completeSignup(emailAddress, signupToken, password, function (err, completed) {
          if (err) {
            console.error(err)
            return res.json({error: 'Error saving new user to DB'})
          }
          if (!completed) {
            return res.json({error: 'Signup link is invalid or has expired'})
          }
          return res.json({})
        })
      }
      if (!user && res.locals.adminRegistrationOpen) {
        user = new User({
          email: emailAddress,
          password: password,
          role: 'admin',
          signupDate: new Date()
        })
        return user.save(function (err) {
          if (err) {
            console.error(err)
            return res.json({error: 'Error saving new user to DB'})
          }
          return res.json({})
        })
      }
      if (checkWhitelist(emailAddress)) {
        return sendWhitelistSignupEmail(user, emailAddress, res)
      }
      if (user) {
        return res.json({error: 'Use the signup link you were sent to finish signing up'})
      }
      return res.json({error: 'Email address not yet whitelisted'})
    })
  })

  router.post('/api/signin', passport.authenticate('local'), function (req, res) {
    // if it makes it here, the authentication succeded
    res.json({})
  })
}

/*  These auth routes should always exist regardless of strategy
============================================================================= */
router.get('/api/signout', function (req, res) {
  req.session = null
  res.json({})
})

module.exports = router
