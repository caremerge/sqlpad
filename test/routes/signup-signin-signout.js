/* eslint-env mocha */
var http = require('http')
var express = require('express')
var bodyParser = require('body-parser')
var cookieParser = require('cookie-parser')
var cookieSession = require('cookie-session')
var passport = require('passport')
var expect = require('chai').expect
var config = require('../../lib/config.js')
var ConfigItem = require('../../models/ConfigItem.js')
var db = require('../../lib/db.js')
var User = require('../../models/User.js')

// Registers the local strategy used by POST /api/signin
require('../../middleware/passport.js')

var SEEDED_ADMIN = 'seeded-admin@example.test'
var INVITED_ADMIN = 'invited-admin@example.test'
var WHITELISTED_EMAIL = 'new-user@example.test'
var OUTSIDE_EMAIL = 'new-user@other.test'
var SIGNED_UP_EDITOR = 'signed-up-editor@example.test'
var NEW_PASSWORD = 'placeholder-new-password'
var EXISTING_PASSWORD = 'placeholder-existing-password'
var WHITELIST = 'example.test'
var TEST_EMAILS = [
  SEEDED_ADMIN,
  INVITED_ADMIN,
  WHITELISTED_EMAIL,
  OUTSIDE_EMAIL,
  SIGNED_UP_EDITOR
]

function setEnvValue (key, value) {
  var item = ConfigItem.findOneByKey(key)
  var previous = item.envValue
  item.envValue = value
  item.computeEffectiveValue()
  return function restore () {
    item.envValue = previous
    item.computeEffectiveValue()
  }
}

describe('routes/signup-signin-signout.js', function () {
  var server
  var restoreAdmin
  var restoreWhitelist
  this.timeout(20000)

  function api (method, path, body, cookies, callback) {
    var payload = body == null ? null : JSON.stringify(body)
    var headers = {}
    if (payload) {
      headers['Content-Type'] = 'application/json'
      headers['Content-Length'] = Buffer.byteLength(payload)
    }
    if (cookies) headers.Cookie = cookies
    var req = http.request({
      host: '127.0.0.1',
      port: server.address().port,
      method: method,
      path: path,
      headers: headers
    }, function (res) {
      var chunks = []
      res.on('data', function (chunk) { chunks.push(chunk) })
      res.on('end', function () {
        var text = Buffer.concat(chunks).toString('utf8')
        var setCookie = res.headers['set-cookie'] || []
        var body = null
        // failed sign-ins respond with plain text or an html error page
        try {
          body = JSON.parse(text)
        } catch (err) {}
        callback(null, {
          status: res.statusCode,
          body: body,
          cookies: setCookie.map(function (cookie) { return cookie.split(';')[0] }).join('; ')
        })
      })
    })
    req.on('error', callback)
    if (payload) req.write(payload)
    req.end()
  }

  function signup (email, signupToken, password, callback) {
    api('POST', '/api/signup', {
      email: email,
      signupToken: signupToken,
      password: password,
      passwordConfirmation: password
    }, '', callback)
  }

  // callback receives (err, currentUser) for the session created by signing in
  function signin (email, password, callback) {
    api('POST', '/api/signin', {email: email, password: password}, '', function (err, res) {
      if (err) return callback(err)
      api('GET', '/api/users/current', null, res.cookies, function (err, current) {
        if (err) return callback(err)
        callback(null, current.body && current.body.user, res.cookies)
      })
    })
  }

  before(function (done) {
    restoreAdmin = setEnvValue('admin', SEEDED_ADMIN)
    restoreWhitelist = setEnvValue('whitelistedDomains', WHITELIST)

    var app = express()
    app.use(bodyParser.json())
    app.use(cookieParser(config.get('passphrase')))
    app.use(cookieSession({secret: config.get('passphrase')}))
    app.use(passport.initialize())
    app.use(passport.session())
    app.use(function (req, res, next) {
      res.locals.user = req.user
      next()
    })
    app.use(require('../../routes/users.js'))
    app.use(require('../../routes/connections.js'))
    app.use(require('../../routes/signup-signin-signout.js'))

    db.load(function (err) {
      if (err) return done(err)
      db.users.remove({email: {$in: TEST_EMAILS}}, {multi: true}, function (err) {
        if (err) return done(err)
        // ensureAdmin runs inside load and seeds the configured admin without a password
        db.load(function (err) {
          if (err) return done(err)
          var invited = new User({email: INVITED_ADMIN, role: 'admin'})
          invited.issueSignupToken()
          invited.save(function (err) {
            if (err) return done(err)
            var signedUp = new User({
              email: SIGNED_UP_EDITOR,
              role: 'editor',
              password: EXISTING_PASSWORD
            })
            signedUp.save(function (err) {
              if (err) return done(err)
              server = app.listen(0, '127.0.0.1', done)
            })
          })
        })
      })
    })
  })

  after(function (done) {
    if (restoreAdmin) restoreAdmin()
    if (restoreWhitelist) restoreWhitelist()
    db.users.remove({email: {$in: TEST_EMAILS}}, {multi: true}, function () {
      if (server) return server.close(done)
      done()
    })
  })

  it('requires the signup token to set the seeded admin password', function (done) {
    User.findOneByEmail(SEEDED_ADMIN, function (err, seeded) {
      if (err) return done(err)
      expect(seeded.role).to.equal('admin')
      expect(seeded.passhash).to.equal(undefined)
      expect(seeded.signupToken).to.be.a('string')
      signup(SEEDED_ADMIN, undefined, NEW_PASSWORD, function (err, res) {
        if (err) return done(err)
        expect(res.body.error).to.be.a('string')
        signin(SEEDED_ADMIN, NEW_PASSWORD, function (err, currentUser, cookies) {
          if (err) return done(err)
          expect(currentUser).to.equal(undefined)
          api('GET', '/api/connections', null, cookies, function (err, res) {
            if (err) return done(err)
            expect(res.status).to.equal(401)
            signup(SEEDED_ADMIN, seeded.signupToken, NEW_PASSWORD, function (err, res) {
              if (err) return done(err)
              expect(res.body).to.deep.equal({})
              signin(SEEDED_ADMIN, NEW_PASSWORD, function (err, currentUser) {
                if (err) return done(err)
                expect(currentUser.email).to.equal(SEEDED_ADMIN)
                expect(currentUser.role).to.equal('admin')
                done()
              })
            })
          })
        })
      })
    })
  })

  it('rejects invalid signup tokens for an invited user', function (done) {
    User.findOneByEmail(INVITED_ADMIN, function (err, invited) {
      if (err) return done(err)
      var wrongToken = invited.signupToken.replace(/./g, '0')
      var attempts = [undefined, '', wrongToken, {$ne: null}, [invited.signupToken]]
      function next (i) {
        if (i === attempts.length) {
          return User.findOneByEmail(INVITED_ADMIN, function (err, user) {
            if (err) return done(err)
            expect(user.passhash).to.equal(undefined)
            expect(user.signupToken).to.equal(invited.signupToken)
            done()
          })
        }
        signup(INVITED_ADMIN, attempts[i], NEW_PASSWORD, function (err, res) {
          if (err) return done(err)
          expect(res.body.error).to.be.a('string')
          next(i + 1)
        })
      }
      next(0)
    })
  })

  it('does not list signup tokens', function (done) {
    signin(SIGNED_UP_EDITOR, EXISTING_PASSWORD, function (err, currentUser, cookies) {
      if (err) return done(err)
      api('GET', '/api/users', null, cookies, function (err, res) {
        if (err) return done(err)
        var emails = res.body.users.map(function (user) { return user.email })
        expect(emails).to.include(INVITED_ADMIN)
        res.body.users.forEach(function (user) {
          expect(user).to.not.have.property('signupToken')
        })
        done()
      })
    })
  })

  it('consumes the signup token of an invited user', function (done) {
    User.findOneByEmail(INVITED_ADMIN, function (err, invited) {
      if (err) return done(err)
      signup(INVITED_ADMIN, invited.signupToken, NEW_PASSWORD, function (err, res) {
        if (err) return done(err)
        expect(res.body).to.deep.equal({})
        signup(INVITED_ADMIN, invited.signupToken, 'placeholder-other-password', function (err, res) {
          if (err) return done(err)
          expect(res.body.error).to.equal('User already signed up')
          signin(INVITED_ADMIN, NEW_PASSWORD, function (err, currentUser) {
            if (err) return done(err)
            expect(currentUser.email).to.equal(INVITED_ADMIN)
            expect(currentUser.role).to.equal('admin')
            done()
          })
        })
      })
    })
  })

  it('does not register a whitelisted domain email without an emailed signup link', function (done) {
    expect(config.smtpConfigured()).to.equal(false)
    signup(WHITELISTED_EMAIL, undefined, NEW_PASSWORD, function (err, res) {
      if (err) return done(err)
      expect(res.body.error).to.be.a('string')
      User.findOneByEmail(WHITELISTED_EMAIL, function (err, user) {
        if (err) return done(err)
        expect(user).to.equal(undefined)
        signin(WHITELISTED_EMAIL, NEW_PASSWORD, function (err, currentUser) {
          if (err) return done(err)
          expect(currentUser).to.equal(undefined)
          done()
        })
      })
    })
  })

  it('does not replace the password of a user that already signed up', function (done) {
    signup(SIGNED_UP_EDITOR, undefined, NEW_PASSWORD, function (err, res) {
      if (err) return done(err)
      expect(res.body.error).to.equal('User already signed up')
      signin(SIGNED_UP_EDITOR, EXISTING_PASSWORD, function (err, currentUser) {
        if (err) return done(err)
        expect(currentUser.email).to.equal(SIGNED_UP_EDITOR)
        expect(currentUser.role).to.equal('editor')
        done()
      })
    })
  })

  it('does not create a user for an email outside the whitelist', function (done) {
    signup(OUTSIDE_EMAIL, undefined, NEW_PASSWORD, function (err, res) {
      if (err) return done(err)
      expect(res.body.error).to.equal('Email address not yet whitelisted')
      User.findOneByEmail(OUTSIDE_EMAIL, function (err, user) {
        if (err) return done(err)
        expect(user).to.equal(undefined)
        done()
      })
    })
  })

})
