/* eslint-env mocha */
var http = require('http')
var expect = require('chai').expect
var express = require('express')
var bodyParser = require('body-parser')
var cookieSession = require('cookie-session')
var passport = require('passport')
var config = require('../../lib/config.js')
var db = require('../../lib/db.js')
var decipher = require('../../lib/decipher.js')
var User = require('../../models/User.js')
var Connection = require('../../models/Connection.js')
var Query = require('../../models/Query.js')
var ConfigItem = require('../../models/ConfigItem.js')

var connectionBody = {
  name: 'Warehouse',
  driver: 'postgres',
  host: 'db.example',
  port: 5432,
  database: 'warehouse',
  username: 'placeholder-db-user',
  password: 'placeholder-db-password',
  postgresSsl: true,
  postgresCert: '/path/to/cert',
  postgresKey: '/path/to/key',
  useSocks: true,
  socksHost: 'proxy.example',
  socksPort: '1080',
  socksUsername: 'placeholder-socks-user',
  socksPassword: 'placeholder-socks-password'
}

describe('routes/connections.js and routes/queries.js', function () {
  var server
  var admin = {}
  var editor = {}
  var connectionId
  var queryId

  before(function (done) {
    db.load(function (err) {
      if (err) return done(err)
      User._removeAll(function () {
        Connection._removeAll(function () {
          Query._removeAll(function () {
            server = startServer()
            server.listen(0, '127.0.0.1', done)
          })
        })
      })
    })
  })

  before(function () {
    return createUser('admin@example.com', 'admin')
      .then(() => createUser('editor@example.com', 'editor'))
      .then(() => signIn(admin, 'admin@example.com'))
      .then(() => signIn(editor, 'editor@example.com'))
      .then(() => request('POST', '/api/connections', admin, connectionBody))
      .then((res) => {
        connectionId = res.json.connection._id
        return request('POST', '/api/queries', editor, {name: 'query', queryText: 'select 1', connectionId: connectionId})
      })
      .then((res) => {
        queryId = res.json.query._id
      })
  })

  after(function (done) {
    setChartLinksRequireAuth(true)
    server.close(done)
  })

  it('stores the SOCKS password encrypted', function (done) {
    Connection.findOneById(connectionId, function (err, connection) {
      if (err) return done(err)
      expect(connection.socksPassword).to.not.equal(connectionBody.socksPassword)
      expect(decipher(connection.socksPassword)).to.equal(connectionBody.socksPassword)
      expect(decipher(connection.password)).to.equal(connectionBody.password)
      done()
    })
  })

  it('GET /api/connections only returns id, name and driver to editors', function () {
    return request('GET', '/api/connections', editor).then((res) => {
      expect(res.json.connections).to.deep.equal([{_id: connectionId, name: 'Warehouse', driver: 'postgres'}])
    })
  })

  it('GET /api/connections/:id only returns id, name and driver to editors', function () {
    return request('GET', '/api/connections/' + connectionId, editor).then((res) => {
      expect(res.json.connection).to.deep.equal({_id: connectionId, name: 'Warehouse', driver: 'postgres'})
    })
  })

  it('GET /api/connections returns editable fields without secrets to admins', function () {
    return request('GET', '/api/connections', admin).then((res) => {
      var connection = res.json.connections[0]
      expect(connection.username).to.equal(connectionBody.username)
      expect(connection.socksHost).to.equal(connectionBody.socksHost)
      expect(connection.password).to.equal('')
      expect(connection.socksPassword).to.equal('')
    })
  })

  it('GET /api/queries/:id does not include connections', function () {
    return request('GET', '/api/queries/' + queryId, editor).then((res) => {
      expect(res.json.query._id).to.equal(queryId)
      expect(res.json).to.have.all.keys('query')
    })
  })

  it('GET /api/queries/:id for a missing query does not include connections', function () {
    return request('GET', '/api/queries/does-not-exist', editor).then((res) => {
      expect(res.json).to.deep.equal({query: {}})
    })
  })

  it('GET /api/queries/:id without auth does not include connections when chart links are public', function () {
    setChartLinksRequireAuth(false)
    return request('GET', '/api/queries/' + queryId, {}).then((res) => {
      setChartLinksRequireAuth(true)
      expect(res.json.query._id).to.equal(queryId)
      expect(res.json).to.have.all.keys('query')
    })
  })

  function startServer () {
    var app = express()
    app.use(bodyParser.json())
    app.use(cookieSession({secret: config.get('passphrase')}))
    app.use(passport.initialize())
    app.use(passport.session())
    require('../../middleware/passport.js')
    app.use(function (req, res, next) {
      res.locals.user = req.user
      next()
    })
    app.use(require('../../routes/connections.js'))
    app.use(require('../../routes/queries.js'))
    app.use(require('../../routes/signup-signin-signout.js'))
    return http.createServer(app)
  }

  function request (method, path, session, body) {
    return new Promise(function (resolve, reject) {
      var payload = body ? JSON.stringify(body) : ''
      var headers = {
        'Connection': 'close',
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
      if (session.cookie) headers.Cookie = session.cookie
      var req = http.request({
        host: '127.0.0.1',
        port: server.address().port,
        method: method,
        path: path,
        headers: headers
      }, function (res) {
        var text = ''
        res.on('data', (chunk) => { text += chunk })
        res.on('end', function () {
          if (res.headers['set-cookie']) {
            session.cookie = res.headers['set-cookie'].map((c) => c.split(';')[0]).join('; ')
          }
          resolve({status: res.statusCode, json: JSON.parse(text)})
        })
      })
      req.on('error', reject)
      req.end(payload)
    })
  }

  function createUser (email, role) {
    return new Promise(function (resolve, reject) {
      new User({email: email, role: role, password: 'placeholder-password'}).save(function (err) {
        if (err) return reject(err)
        resolve()
      })
    })
  }

  function signIn (session, email) {
    return request('POST', '/api/signin', session, {email: email, password: 'placeholder-password'})
      .then((res) => expect(res.status).to.equal(200))
  }

  function setChartLinksRequireAuth (value) {
    ConfigItem.findOneByKey('tableChartLinksRequireAuth').setDbValue(value)
  }
})
