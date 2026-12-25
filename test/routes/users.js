/* eslint-env mocha */
var http = require('http')
var express = require('express')
var bodyParser = require('body-parser')
var cookieSession = require('cookie-session')
var passport = require('passport')
var uuid = require('uuid')
var expect = require('chai').expect
var User = require('../../models/User.js')
var db = require('../../lib/db.js')
var config = require('../../lib/config.js')

require('../../middleware/passport.js')

var PASSWORD = 'test-password-placeholder'
var ROLES = ['admin', 'editor', 'viewer']
var EMAILS = ROLES.map(function (role) { return role + '.users-route@test.com' })

function buildApp () {
  var app = express()
  app.use(bodyParser.json())
  app.use(cookieSession({secret: config.get('passphrase')}))
  app.use(passport.initialize())
  app.use(passport.session())
  app.use(function (req, res, next) {
    res.locals.user = req.user
    next()
  })
  app.use(require('../../routes/users.js'))
  app.use(require('../../routes/password-reset.js'))
  app.use(require('../../routes/signup-signin-signout.js'))
  // keep expected 'must be an admin' errors out of the test output
  app.use(function (err, req, res, next) {
    res.status(403).json({error: err.message})
  })
  return app
}

function request (port, method, path, body, cookie) {
  return new Promise(function (resolve, reject) {
    var payload = body ? JSON.stringify(body) : ''
    var headers = {'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload)}
    if (cookie) headers.Cookie = cookie
    var req = http.request({host: '127.0.0.1', port: port, method: method, path: path, headers: headers}, function (res) {
      var chunks = []
      res.on('data', function (chunk) { chunks.push(chunk) })
      res.on('end', function () {
        var text = Buffer.concat(chunks).toString('utf8')
        var cookies = [].concat(res.headers['set-cookie'] || [])
        resolve({
          statusCode: res.statusCode,
          text: text,
          json: JSON.parse(text),
          cookie: cookies.map(function (line) { return line.split(';')[0] }).join('; ')
        })
      })
    })
    req.on('error', reject)
    req.end(payload)
  })
}

function saveUser (fields) {
  return new Promise(function (resolve, reject) {
    new User(fields).save(function (err, user) {
      if (err) return reject(err)
      resolve(user)
    })
  })
}

describe('routes/users.js', function () {
  this.timeout(20000)
  var server
  var port
  var users = {}

  function signIn (role) {
    return request(port, 'POST', '/api/signin', {email: users[role].email, password: PASSWORD})
      .then(function (res) {
        expect(res.json.error).to.equal(undefined)
        return res.cookie
      })
  }

  function generateAdminResetLink () {
    var passwordResetId = uuid.v4()
    return signIn('admin').then(function (cookie) {
      return request(port, 'PUT', '/api/users/' + users.admin._id, {passwordResetId: passwordResetId}, cookie)
    }).then(function (res) {
      expect(res.json.error).to.equal(undefined)
      return passwordResetId
    })
  }

  function removeTestUsers (done) {
    db.users.remove({email: {$in: EMAILS}}, {multi: true}, done)
  }

  before(function (done) {
    db.load(function (err) {
      if (err) return done(err)
      removeTestUsers(function (err) {
        if (err) return done(err)
        var saved = ROLES.reduce(function (chain, role, i) {
          return chain.then(function () {
            return saveUser({email: EMAILS[i], role: role, password: PASSWORD})
          }).then(function (user) { users[role] = user })
        }, Promise.resolve())
        saved.then(function () {
          server = buildApp().listen(0, '127.0.0.1', function () {
            port = server.address().port
            done()
          })
        }).catch(done)
      })
    })
  })

  after(function (done) {
    removeTestUsers(function () {
      if (server) server.close(done)
      else done()
    })
  })

  describe('GET /api/users', function () {
    it('lists users, including password reset links, for admins', function () {
      return generateAdminResetLink().then(function (passwordResetId) {
        return signIn('admin').then(function (cookie) {
          return request(port, 'GET', '/api/users', null, cookie)
        }).then(function (res) {
          expect(res.statusCode).to.equal(200)
          var admin = res.json.users.find(function (user) { return user._id === users.admin._id })
          expect(admin.passwordResetId).to.equal(passwordResetId)
        })
      })
    })

    ;['editor', 'viewer'].forEach(function (role) {
      it('is not available to ' + role + 's', function () {
        var passwordResetId
        return generateAdminResetLink().then(function (id) {
          passwordResetId = id
          return signIn(role)
        }).then(function (cookie) {
          return request(port, 'GET', '/api/users', null, cookie)
        }).then(function (res) {
          expect(res.statusCode).to.equal(403)
          expect(res.json.users).to.equal(undefined)
          expect(res.text).to.not.include(passwordResetId)
        })
      })
    })
  })
})
