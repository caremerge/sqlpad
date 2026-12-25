/* eslint-env mocha */
var fs = require('fs')
var http = require('http')
var os = require('os')
var path = require('path')
var express = require('express')
var bodyParser = require('body-parser')
var passport = require('passport')
var expect = require('chai').expect
var config = require('../../lib/config.js')
var db = require('../../lib/db.js')
var User = require('../../models/User.js')

var CACHE_DIR = path.resolve(config.get('dbPath'), 'cache')
var EMAIL = 'query-result-viewer@test.com'
var PASSWORD = 'test-password'

describe('routes/query-result.js', function () {
  var server
  var outsideDir

  before(function (done) {
    outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sqlpad-query-result-test-'))
    var app = express()
    app.use(bodyParser.json())
    app.use(passport.initialize())
    require('../../middleware/passport.js')
    app.use(require('../../routes/query-result.js'))
    db.load(function (err) {
      if (err) return done(err)
      User.findOneByEmail(EMAIL, function (err, existing) {
        if (err) return done(err)
        var user = existing || new User({email: EMAIL, role: 'viewer'})
        user.password = PASSWORD
        user.save(function (err) {
          if (err) return done(err)
          server = app.listen(0, '127.0.0.1', done)
        })
      })
    })
  })

  after(function (done) {
    fs.readdirSync(outsideDir).forEach(function (file) {
      fs.unlinkSync(path.join(outsideDir, file))
    })
    fs.rmdirSync(outsideDir)
    server.close(done)
  })

  function postQueryResult (cacheKey, callback) {
    var payload = JSON.stringify({
      connectionId: 'no-such-connection',
      cacheKey: cacheKey,
      queryName: 'Daily totals',
      queryText: 'SELECT 1'
    })
    var req = http.request({
      host: '127.0.0.1',
      port: server.address().port,
      path: '/api/query-result',
      method: 'POST',
      auth: EMAIL + ':' + PASSWORD,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    }, function (res) {
      var body = ''
      res.on('data', function (chunk) { body += chunk })
      res.on('end', function () {
        callback(null, res.statusCode, JSON.parse(body))
      })
    })
    req.on('error', callback)
    req.end(payload)
  }

  describe('POST /api/query-result', function () {
    it('accepts a uuid cache key', function (done) {
      postQueryResult('0e8400e2-9b1d-11e7-8f1a-0a1b2c3d4e5f', function (err, status, body) {
        if (err) return done(err)
        expect(status).to.equal(200)
        expect(body.error).to.equal('Please choose a connection')
        done()
      })
    })

    it('rejects a cache key that is not a uuid', function (done) {
      var cacheKey = path.relative(CACHE_DIR, path.join(outsideDir, 'results'))
      postQueryResult(cacheKey, function (err, status, body) {
        if (err) return done(err)
        expect(body.error).to.equal('cacheKey must be a UUID')
        expect(fs.readdirSync(outsideDir)).to.deep.equal([])
        done()
      })
    })
  })
})
