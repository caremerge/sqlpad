/* eslint-env mocha */
var expect = require('chai').expect
var express = require('express')
var bodyParser = require('body-parser')
var cookieSession = require('cookie-session')
var passport = require('passport')
var nodemailer = require('nodemailer')
var request = require('supertest')
var db = require('../../lib/db.js')
var ConfigItem = require('../../models/ConfigItem.js')
var User = require('../../models/User.js')
var authThrottle = require('../../lib/auth-throttle.js')
var mustBeAuthenticated = require('../../middleware/must-be-authenticated.js')
require('../../middleware/passport.js')

var PASSWORD = 'placeholder-password'

function createApp () {
  var app = express()
  app.use(bodyParser.json())
  app.use(cookieSession({secret: 'placeholder-secret'}))
  app.use(passport.initialize())
  app.use(passport.session())
  app.use(require('../../routes/signup-signin-signout.js'))
  app.use(require('../../routes/forgot-password.js'))
  app.use(require('../../routes/password-reset.js'))
  app.use(require('../../routes/config-values.js'))
  app.get('/api/whoami', mustBeAuthenticated, function (req, res) {
    res.json({email: req.user.email})
  })
  return app
}

function setConfig (key, value) {
  var item = ConfigItem.findOneByKey(key)
  item.cliValue = value
  item.computeEffectiveValue()
}

function basicAuth (email, password) {
  return 'Basic ' + Buffer.from(email + ':' + password).toString('base64')
}

function clearThrottles () {
  ['signIn', 'passwordResetRequest', 'passwordReset'].forEach(function (name) {
    Object.keys(authThrottle[name]).forEach(function (scope) {
      authThrottle[name][scope].entries.clear()
    })
  })
}

function sequence (count, fn) {
  var statuses = []
  var next = Promise.resolve()
  for (var i = 0; i < count; i++) {
    next = next.then(fn.bind(null, i)).then(function (res) {
      statuses.push(res.status)
    })
  }
  return next.then(function () { return statuses })
}

describe('authentication routes', function () {
  var app = createApp()
  var user = new User({email: 'auth-routes@test.com', role: 'admin', password: PASSWORD})
  var sentMail = []
  var createTransport = nodemailer.createTransport
  var smtpKeys = ['smtpHost', 'smtpUser', 'smtpFrom', 'smtpPort', 'publicUrl', 'smtpPassword', 'admin']

  before(function (done) {
    setConfig('smtpHost', 'localhost')
    setConfig('smtpUser', 'smtp-user')
    setConfig('smtpFrom', 'sqlpad@test.com')
    setConfig('smtpPort', 25)
    setConfig('publicUrl', 'http://localhost')
    setConfig('smtpPassword', 'placeholder-smtp-password')
    nodemailer.createTransport = function () {
      return {
        sendMail: function (options, callback) {
          sentMail.push(options)
          callback(null, {})
        }
      }
    }
    db.load(function (err) {
      if (err) return done(err)
      setConfig('admin', user.email)
      db.users.remove({email: user.email}, {multi: true}, function (err) {
        if (err) return done(err)
        user.save(done)
      })
    })
  })

  after(function () {
    nodemailer.createTransport = createTransport
    smtpKeys.forEach(function (key) { setConfig(key, null) })
  })

  beforeEach(function () {
    clearThrottles()
    sentMail.length = 0
  })

  describe('GET /api/config', function () {
    it('omits the admin email and sensitive values', function () {
      return request(app).get('/api/config').expect(200).then(function (res) {
        expect(res.text).to.not.contain(user.email)
        expect(res.text).to.not.contain('placeholder-smtp-password')
        expect(res.body.config).to.include.keys('baseUrl')
      })
    })
  })

  describe('POST /api/signin', function () {
    function signIn (password, email) {
      return request(app).post('/api/signin').send({email: email || user.email, password: password})
    }

    it('signs in with the correct password', function () {
      return signIn(PASSWORD).expect(200)
    })

    it('refuses further attempts, even correct ones, after repeated failures', function () {
      return sequence(5, function (i) { return signIn('wrong-' + i) }).then(function (statuses) {
        expect(statuses).to.deep.equal([401, 401, 401, 401, 401])
        return signIn(PASSWORD, user.email.toUpperCase()).expect(429)
      }).then(function (res) {
        expect(Number(res.headers['retry-after'])).to.be.above(0)
      })
    })

    it('limits concurrent guesses', function () {
      var guesses = []
      for (var i = 0; i < 20; i++) guesses.push(signIn('wrong-' + i))
      return Promise.all(guesses).then(function (responses) {
        var checked = responses.filter(function (res) { return res.status === 401 })
        expect(checked).to.have.lengthOf(5)
        return signIn(PASSWORD).expect(429)
      })
    })

    it('clears the account failures after a successful sign-in', function () {
      return sequence(4, function (i) { return signIn('wrong-' + i) }).then(function () {
        return signIn(PASSWORD).expect(200)
      }).then(function () {
        return sequence(4, function (i) { return signIn('wrong-' + i) })
      }).then(function (statuses) {
        expect(statuses).to.deep.equal([401, 401, 401, 401])
      })
    })

    it('limits guesses across accounts from one client', function () {
      return sequence(21, function (i) {
        return signIn('wrong', 'unknown-' + i + '@test.com')
      }).then(function (statuses) {
        expect(statuses.slice(0, 20).every(function (s) { return s === 401 })).to.equal(true)
        expect(statuses[20]).to.equal(429)
      })
    })
  })

  describe('HTTP basic auth', function () {
    function whoami (password) {
      return request(app).get('/api/whoami').set('Authorization', basicAuth(user.email, password))
    }

    it('shares the sign-in limit', function () {
      return whoami(PASSWORD).expect(200).then(function () {
        return sequence(5, function (i) { return whoami('wrong-' + i) })
      }).then(function (statuses) {
        expect(statuses).to.deep.equal([401, 401, 401, 401, 401])
        return whoami(PASSWORD).expect(401)
      }).then(function () {
        return request(app).post('/api/signin').send({email: user.email, password: PASSWORD}).expect(429)
      })
    })
  })

  describe('POST /api/forgot-password', function () {
    function forgotPassword (email) {
      return request(app).post('/api/forgot-password').send({email: email})
    }

    it('caps reset emails per address', function () {
      return sequence(5, function () { return forgotPassword(user.email) }).then(function (statuses) {
        expect(statuses).to.deep.equal([200, 200, 200, 429, 429])
        expect(sentMail).to.have.lengthOf(3)
      })
    })

    it('responds the same for unknown addresses', function () {
      return sequence(4, function () { return forgotPassword('unknown@test.com') }).then(function (statuses) {
        expect(statuses).to.deep.equal([200, 200, 200, 429])
        expect(sentMail).to.have.lengthOf(0)
      })
    })

    it('rejects a non-string email', function () {
      return forgotPassword({$ne: null}).expect(200).then(function (res) {
        expect(res.body.error).to.equal('Email address must be provided')
        expect(sentMail).to.have.lengthOf(0)
      })
    })
  })

  describe('POST /api/password-reset/:passwordResetId', function () {
    function resetPassword (id, password) {
      return request(app).post('/api/password-reset/' + id)
        .send({email: user.email, password: password, passwordConfirmation: password})
    }

    it('completes a reset with an emailed id', function () {
      return request(app).post('/api/forgot-password').send({email: user.email}).expect(200).then(function () {
        return new Promise(function (resolve, reject) {
          User.findOneByEmail(user.email, function (err, found) {
            if (err) return reject(err)
            resolve(found.passwordResetId)
          })
        })
      }).then(function (id) {
        return resetPassword(id, PASSWORD).expect(200)
      }).then(function (res) {
        expect(res.body.error).to.equal(undefined)
        return request(app).post('/api/signin').send({email: user.email, password: PASSWORD}).expect(200)
      })
    })

    it('refuses further attempts after repeated unknown ids', function () {
      return sequence(6, function (i) {
        return resetPassword('00000000-0000-4000-8000-00000000000' + i, 'wrong-' + i)
      }).then(function (statuses) {
        expect(statuses).to.deep.equal([200, 200, 200, 200, 200, 429])
        return request(app).get('/api/password-reset/00000000-0000-4000-8000-000000000009').expect(429)
      })
    })
  })
})
