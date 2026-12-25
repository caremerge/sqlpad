/* eslint-disable no-unused-expressions */
/* eslint-env mocha */
var expect = require('chai').expect
var crypto = require('crypto')
var fs = require('fs')
var http = require('http')
var os = require('os')
var path = require('path')
var spawn = require('child_process').spawn
var rimraf = require('rimraf')

var sensitiveValues = {
  passphrase: 'test-passphrase',
  certPassphrase: 'test-cert-passphrase',
  googleClientSecret: 'test-google-client-secret',
  smtpPassword: 'test-smtp-password',
  slackWebhook: 'https://hooks.slack.test/services/test-webhook',
  admin: 'admin@example.test'
}

describe('config routes', function () {
  this.timeout(30000)

  var server
  var dbPath
  var port = 25000 + Math.floor(Math.random() * 20000)
  var adminCookie
  var editorCookie
  var adminId

  before(function () {
    dbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'sqlpad-test-'))
    sensitiveValues.keyPath = path.join(dbPath, 'test-key.pem')

    server = spawn(process.execPath, ['server.js'], {
      cwd: path.join(__dirname, '../..'),
      env: Object.assign({}, process.env, {
        HOME: dbPath,
        SQLPAD_DB_PATH: dbPath,
        SQLPAD_PORT: String(port),
        SQLPAD_IP: '127.0.0.1',
        SQLPAD_DEBUG: 'false',
        SQLPAD_PASSPHRASE: sensitiveValues.passphrase,
        CERT_PASSPHRASE: sensitiveValues.certPassphrase,
        KEY_PATH: sensitiveValues.keyPath,
        GOOGLE_CLIENT_ID: 'test-google-client-id',
        GOOGLE_CLIENT_SECRET: sensitiveValues.googleClientSecret,
        PUBLIC_URL: 'http://127.0.0.1:' + port,
        SQLPAD_SMTP_USER: 'test-smtp-user',
        SQLPAD_SMTP_PASSWORD: sensitiveValues.smtpPassword,
        SQLPAD_SMTP_HOST: 'smtp.example.test',
        SQLPAD_SMTP_PORT: '587',
        SQLPAD_SMTP_FROM: 'sqlpad@example.test',
        SQLPAD_ADMIN: sensitiveValues.admin,
        WHITELISTED_DOMAINS: 'example.test'
      })
    })

    return waitForServer()
      .then(() => signUpAndIn(sensitiveValues.admin))
      .then(cookie => {
        adminCookie = cookie
        return request('POST', '/api/config-values/slackWebhook', {
          cookie: adminCookie,
          body: {value: sensitiveValues.slackWebhook}
        })
      })
      .then(() => request('POST', '/api/users', {
        cookie: adminCookie,
        body: {email: 'editor@example.test', role: 'editor'}
      }))
      .then(() => signUpAndIn('editor@example.test'))
      .then(cookie => {
        editorCookie = cookie
        return request('GET', '/api/app', {cookie: adminCookie})
      })
      .then(res => {
        adminId = res.json.currentUser._id
        expect(adminId).to.be.a('string')
      })
  })

  after(function () {
    if (server) server.kill()
    rimraf.sync(dbPath)
  })

  it('GET /api/app returns only public settings to anonymous callers', function () {
    return Promise.all([
      request('GET', '/api/app'),
      request('GET', '/signin/api/app')
    ]).then(responses => {
      responses.forEach(res => {
        expect(res.status).to.equal(200)
        expect(res.json.config).to.have.all.keys(
          'baseUrl',
          'allowCsvDownload',
          'editorWordWrap',
          'showSchemaCopyButton'
        )
        expect(res.json.passport.strategies).to.include.keys('local', 'google')
        expectNoSensitiveValues(res.body)
      })
    })
  })

  it('GET /api/config requires an admin', function () {
    return Promise.all([
      request('GET', '/api/config'),
      request('GET', '/api/config', {cookie: editorCookie})
    ]).then(responses => {
      responses.forEach(res => {
        expect(res.status).to.not.equal(200)
        expectNoSensitiveValues(res.body)
      })
    })
  })

  it('GET /api/config masks sensitive values for an admin', function () {
    return request('GET', '/api/config', {cookie: adminCookie}).then(res => {
      expect(res.status).to.equal(200)
      expect(res.json.config.passphrase).to.equal('**********')
      expect(res.json.config.googleClientSecret).to.equal('**********')
      expect(res.json.config.smtpPassword).to.equal('**********')
      expect(res.json.config.certPassphrase).to.equal('**********')
    })
  })

  it('GET /api/config-items masks sensitive env values for an admin', function () {
    return request('GET', '/api/config-items', {cookie: adminCookie}).then(res => {
      expect(res.status).to.equal(200)
      expect(res.body).to.not.include(sensitiveValues.passphrase)
      expect(res.body).to.not.include(sensitiveValues.certPassphrase)
      expect(res.body).to.not.include(sensitiveValues.googleClientSecret)
    })
  })

  it('signs sessions with the session secret, not the passphrase', function () {
    var sessionSecret = fs.readFileSync(path.join(dbPath, 'session-secret'), 'utf8')
    return Promise.all([
      request('GET', '/api/app', {cookie: sessionCookie(sensitiveValues.passphrase, adminId)}),
      request('GET', '/api/app', {cookie: sessionCookie(sessionSecret, adminId)})
    ]).then(responses => {
      expect(responses[0].json.currentUser).to.not.exist
      expect(responses[1].json.currentUser._id).to.equal(adminId)
    })
  })

  function expectNoSensitiveValues (body) {
    Object.keys(sensitiveValues).forEach(key => {
      expect(body, key).to.not.include(sensitiveValues[key])
    })
  }

  function signUpAndIn (email) {
    var password = 'test-password'
    return request('POST', '/api/signup', {
      body: {email: email, password: password, passwordConfirmation: password}
    }).then(res => {
      expect(res.status).to.equal(200)
      return request('POST', '/api/signin', {body: {email: email, password: password}})
    }).then(res => {
      expect(res.status).to.equal(200)
      return res.headers['set-cookie'].map(c => c.split(';')[0]).join('; ')
    })
  }

  function waitForServer (attempts) {
    attempts = attempts || 40
    return request('GET', '/api/app').catch(err => {
      if (attempts <= 1) throw err
      return new Promise(resolve => setTimeout(resolve, 250))
        .then(() => waitForServer(attempts - 1))
    })
  }

  function request (method, requestPath, options) {
    options = options || {}
    var data = options.body ? JSON.stringify(options.body) : null
    var headers = {}
    if (data) {
      headers['Content-Type'] = 'application/json'
      headers['Content-Length'] = Buffer.byteLength(data)
    }
    if (options.cookie) headers.Cookie = options.cookie

    return new Promise((resolve, reject) => {
      var req = http.request({
        hostname: '127.0.0.1',
        port: port,
        path: requestPath,
        method: method,
        headers: headers
      }, res => {
        var chunks = []
        res.on('data', chunk => chunks.push(chunk))
        res.on('end', () => {
          var body = Buffer.concat(chunks).toString('utf8')
          var json
          try {
            json = JSON.parse(body)
          } catch (err) {}
          resolve({status: res.statusCode, headers: res.headers, body: body, json: json})
        })
      })
      req.on('error', reject)
      if (data) req.write(data)
      req.end()
    })
  }
})

// cookie-session stores the session as base64 JSON and signs it with keygrip
function sessionCookie (secret, userId) {
  var value = Buffer.from(JSON.stringify({passport: {user: userId}})).toString('base64')
  var signature = crypto.createHmac('sha1', secret)
    .update('express:sess=' + value)
    .digest('base64')
    .replace(/\/|\+|=/g, c => ({'/': '_', '+': '-', '=': ''})[c])
  return 'express:sess=' + value + '; express:sess.sig=' + signature
}
