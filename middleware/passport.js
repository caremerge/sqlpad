var passport = require('passport')
var PassportLocalStrategy = require('passport-local').Strategy
var PassportGoogleStrategy = require('passport-google-oauth2').Strategy
var BasicStrategy = require('passport-http').BasicStrategy
var User = require('../models/User.js')
var config = require('../lib/config.js')
var checkWhitelist = require('../lib/check-whitelist.js')
var authThrottle = require('../lib/auth-throttle.js')
var async = require('async')

const BASE_URL = config.get('baseUrl')
const GOOGLE_CLIENT_ID = config.get('googleClientId')
const GOOGLE_CLIENT_SECRET = config.get('googleClientSecret')
const PUBLIC_URL = config.get('publicUrl')
const DISABLE_USERPASS_AUTH = config.get('disableUserpassAuth')

passport.serializeUser(function (user, done) {
  done(null, user.id)
})

passport.deserializeUser(function (id, done) {
  User.findOneById(id, function (err, user) {
    if (err) return done(err)
    if (user) {
      done(null, {
        id: user._id,
        _id: user._id,
        role: user.role,
        email: user.email
      })
    } else {
      done(null, false)
    }
  })
})

// Shared by every strategy that checks a password. Attempts are throttled
// per account and per client before the password is compared.
function verifyPassword (req, email, password, done) {
  if (typeof email !== 'string' || typeof password !== 'string') {
    return done(null, false, {message: 'wrong email or password'})
  }
  var accountKey = authThrottle.accountKey(email)
  var clientKey = authThrottle.clientKey(req)
  var retryAfter = authThrottle.attempt([
    [authThrottle.signIn.account, accountKey],
    [authThrottle.signIn.client, clientKey]
  ])
  if (retryAfter) {
    return done(null, false, {message: 'too many attempts', retryAfter: retryAfter})
  }
  User.findOneByEmail(email, function (err, user) {
    if (err) return done(err)
    if (!user || !user.passhash) return done(null, false, {message: 'wrong email or password'})
    user.comparePasswordToHash(password, function (err, isMatch) {
      if (err) return done(err)
      if (!isMatch) return done(null, false, {message: 'wrong email or password'})
      authThrottle.signIn.account.reset(accountKey)
      authThrottle.signIn.client.release(clientKey)
      return done(null, user)
    })
  })
}

if (!DISABLE_USERPASS_AUTH) {
  passport.use(new PassportLocalStrategy({
    usernameField: 'email',
    passReqToCallback: true
  }, function passportLocalStrategyHandler (req, email, password, done) {
    verifyPassword(req, email, password, function (err, user, info) {
      if (err || !user) return done(err, user, info)
      return done(null, {
        id: user._id,
        _id: user._id,
        role: user.role,
        email: user.email
      })
    })
  }))

  passport.use(new BasicStrategy({passReqToCallback: true}, verifyPassword))
}

if (GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET && PUBLIC_URL) {
  passport.use(new PassportGoogleStrategy({
    clientID: GOOGLE_CLIENT_ID,
    clientSecret: GOOGLE_CLIENT_SECRET,
    callbackURL: PUBLIC_URL + BASE_URL + '/auth/google/callback',
    passReqToCallback: true
  }, passportGoogleStrategyHandler))
}

function passportGoogleStrategyHandler (request, accessToken, refreshToken, profile, done) {
  async.waterfall([
    function getOpenAdminRegistration (next) {
      var data = {}
      User.adminRegistrationOpen(function (err, openReg) {
        data.openAdminRegistration = openReg
        next(err, data)
      })
    },
    function getUserForProfileEmail (data, next) {
      User.findOneByEmail(profile.email, function (err, user) {
        data.user = user
        next(err, data)
      })
    },
    function createUserIfNeeded (data, next) {
      if (data.user) return next(null, data)
      if (data.openAdminRegistration || checkWhitelist(profile.email)) {
        data.user = new User({
          email: profile.email,
          role: (data.openAdminRegistration ? 'admin' : 'editor')
        })
        return next(null, data)
      }
      // at this point we don't have an error, but authentication is invalid
      // per passport docs, we call done() here without an error
      // instead passing false for user and a message why
      return done(null, false, {message: "You haven't been invited by an admin yet."})
    },
    function saveUser (data, next) {
      data.user.signupDate = new Date()
      data.user.save(function (err, newUser) {
        data.user = newUser
        return next(err, data)
      })
    }
  ], function (err, data) {
    if (err) return done(err, null)
    return done(null, {
      id: data.user._id,
      _id: data.user._id,
      email: data.user.email,
      role: data.user.role
    })
  })
}
