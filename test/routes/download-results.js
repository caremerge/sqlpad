/* eslint-env mocha */
var http = require('http')
var express = require('express')
var bodyParser = require('body-parser')
var cookieParser = require('cookie-parser')
var cookieSession = require('cookie-session')
var passport = require('passport')
var xlsx = require('node-xlsx')
var expect = require('chai').expect
var config = require('../../lib/config.js')
var db = require('../../lib/db.js')
var ConfigItem = require('../../models/ConfigItem.js')
var QueryResult = require('../../models/QueryResult.js')
var User = require('../../models/User.js')
var Connection = require('../../models/Connection.js')
var Query = require('../../models/Query.js')
var Cache = require('../../models/Cache.js')

var RESULT_VALUE = 'ledger-row-7f3a9c'
var USER_EMAIL = 'download-results@example.com'
var USER_PASSWORD = 'placeholder-password'

// The drivers need a live database server, so stand in for run-query.js
// with a result that has the same shape the drivers produce
var runQueryPath = require.resolve('../../lib/run-query.js')
require.cache[runQueryPath] = {
  id: runQueryPath,
  filename: runQueryPath,
  loaded: true,
  exports: function runQuery (queryText, connection, callback) {
    var queryResult = new QueryResult()
    queryResult.timerStart()
    queryResult.addRow({account: RESULT_VALUE})
    queryResult.timerStop()
    callback(null, queryResult)
  }
}

require('../../middleware/passport.js')
var queryResultRouter = require('../../routes/query-result.js')
var downloadResultsRouter = require('../../routes/download-results.js')

function buildApp () {
  var app = express()
  app.use(bodyParser.json())
  app.use(cookieParser(config.get('passphrase')))
  app.use(cookieSession({secret: config.get('passphrase')}))
  app.use(passport.initialize())
  app.use(passport.session())
  app.use(config.get('baseUrl'), queryResultRouter)
  app.use(config.get('baseUrl'), downloadResultsRouter)
  // keep expected 'Cache not found' errors out of the test output
  app.use(function (err, req, res, next) {
    res.status(err.status || 500).send(err.message)
  })
  return app
}

var signedIn = {
  Authorization: 'Basic ' + Buffer.from(USER_EMAIL + ':' + USER_PASSWORD).toString('base64')
}

function request (server, options, callback) {
  var body = options.body ? JSON.stringify(options.body) : null
  var headers = Object.assign({}, options.headers)
  if (body) headers['Content-Type'] = 'application/json'
  var req = http.request({
    hostname: '127.0.0.1',
    port: server.address().port,
    path: config.get('baseUrl') + options.path,
    method: options.method || 'GET',
    headers: headers
  }, function (res) {
    var chunks = []
    res.on('data', function (chunk) {
      chunks.push(chunk)
    })
    res.on('end', function () {
      callback(null, {statusCode: res.statusCode, body: Buffer.concat(chunks)})
    })
  })
  req.on('error', callback)
  if (body) req.write(body)
  req.end()
}

function containsResult (body) {
  if (body.toString('utf8').indexOf(RESULT_VALUE) !== -1) return true
  try {
    return JSON.stringify(xlsx.parse(body)).indexOf(RESULT_VALUE) !== -1
  } catch (e) {
    return false
  }
}

describe('routes/download-results.js', function () {
  var server
  var user
  var connection
  var savedQuery
  var cacheKey

  function runSavedQuery (headers, callback) {
    request(server, {path: '/api/query-result/' + savedQuery._id, headers: headers}, function (err, res) {
      if (err) return callback(err)
      callback(null, JSON.parse(res.body.toString('utf8')))
    })
  }

  function expectDownload (path, headers, allowed, done) {
    request(server, {path: path, headers: headers}, function (err, res) {
      if (err) return done(err)
      expect(containsResult(res.body)).to.equal(allowed)
      if (allowed) expect(res.statusCode).to.equal(200)
      done()
    })
  }

  before(function (done) {
    server = http.createServer(buildApp()).listen(0, '127.0.0.1', function () {
      db.load(function (err) {
        if (err) return done(err)
        user = new User({email: USER_EMAIL, role: 'editor', password: USER_PASSWORD})
        user.save(function (err, newUser) {
          if (err) return done(err)
          user = newUser
          new Connection({
            name: 'download-results-test',
            driver: 'postgres',
            host: '127.0.0.1',
            database: 'download_results_test'
          }).save(function (err, newConnection) {
            if (err) return done(err)
            connection = newConnection
            new Query({
              name: 'ledger export',
              connectionId: connection._id,
              queryText: 'select account from ledger',
              createdBy: USER_EMAIL,
              modifiedBy: USER_EMAIL
            }).save(function (err, newQuery) {
              if (err) return done(err)
              savedQuery = newQuery
              runSavedQuery(signedIn, function (err, json) {
                if (err) return done(err)
                expect(json.queryResult.rows).to.deep.equal([{account: RESULT_VALUE}])
                cacheKey = json.queryResult.cacheKey
                done()
              })
            })
          })
        })
      })
    })
  })

  after(function (done) {
    Query.removeOneById(savedQuery._id, function () {
      Connection.removeOneById(connection._id, function () {
        User.removeOneById(user._id, function () {
          Cache.removeAll(function () {
            server.close(done)
          })
        })
      })
    })
  })

  it('keys result files by a per-execution key, not the saved query id', function (done) {
    expect(cacheKey).to.be.a('string').and.not.equal(savedQuery._id)
    runSavedQuery(signedIn, function (err, json) {
      if (err) return done(err)
      expect(json.queryResult.cacheKey).to.not.equal(cacheKey)
      done()
    })
  })

  it('ignores a cache key chosen by the client', function (done) {
    request(server, {
      method: 'POST',
      path: '/api/query-result',
      headers: signedIn,
      body: {
        connectionId: connection._id,
        cacheKey: savedQuery._id,
        queryName: 'ledger export',
        queryText: 'select account from ledger'
      }
    }, function (err, res) {
      if (err) return done(err)
      expect(JSON.parse(res.body.toString('utf8')).queryResult.cacheKey).to.not.equal(savedQuery._id)
      expectDownload('/download-results/' + savedQuery._id + '.csv', signedIn, false, done)
    })
  })

  it('sends csv to a signed-in user', function (done) {
    expectDownload('/download-results/' + cacheKey + '.csv', signedIn, true, done)
  })

  it('sends xlsx to a signed-in user', function (done) {
    expectDownload('/download-results/' + cacheKey + '.xlsx', signedIn, true, done)
  })

  it('requires sign in to download csv', function (done) {
    expectDownload('/download-results/' + cacheKey + '.csv', {}, false, done)
  })

  it('requires sign in to download xlsx', function (done) {
    expectDownload('/download-results/' + cacheKey + '.xlsx', {}, false, done)
  })

  it('does not serve files by saved query id', function (done) {
    expectDownload('/download-results/' + savedQuery._id + '.csv', {}, false, function (err) {
      if (err) return done(err)
      expectDownload('/download-results/' + savedQuery._id + '.xlsx', signedIn, false, done)
    })
  })

  it('does not serve expired results', function (done) {
    var queryResult = new QueryResult()
    queryResult.addRow({account: RESULT_VALUE})
    new Cache({
      cacheKey: 'expired-download-results-test',
      queryName: 'expired',
      expiration: new Date(Date.now() - 1000)
    }).save(function (err, cache) {
      if (err) return done(err)
      cache.writeCsv(queryResult, function () {
        expectDownload('/download-results/' + cache.cacheKey + '.csv', signedIn, false, done)
      })
    })
  })

  describe('when table/chart links do not require auth', function () {
    var requireAuthItem = ConfigItem.findOneByKey('tableChartLinksRequireAuth')

    before(function () {
      requireAuthItem.setDbValue(false)
    })

    after(function () {
      requireAuthItem.setDbValue(null)
    })

    it('only serves the execution an anonymous user ran', function (done) {
      runSavedQuery({}, function (err, json) {
        if (err) return done(err)
        expectDownload('/download-results/' + json.queryResult.cacheKey + '.csv', {}, true, function (err) {
          if (err) return done(err)
          expectDownload('/download-results/' + savedQuery._id + '.csv', {}, false, done)
        })
      })
    })
  })
})
