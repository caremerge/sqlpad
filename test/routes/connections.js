/* eslint-env mocha */
var expect = require('chai').expect

function get (router, url) {
  return new Promise(function (resolve, reject) {
    var req = {
      method: 'GET',
      url: url,
      user: {role: 'editor'},
      isAuthenticated: function () { return true }
    }
    router.handle(req, {json: resolve}, function (err) {
      reject(err || new Error('No route for ' + url))
    })
  })
}

describe('routes/connections.js', function () {
  var router
  var Connection
  var originalFindAll
  var originalFindOneById

  function storedConnection () {
    return new Connection({
      _id: 'connection-id',
      name: 'warehouse',
      driver: 'postgres',
      username: '',
      password: 'encrypted-password',
      useSocks: true,
      socksUsername: 'placeholder-socks-user',
      socksPassword: 'placeholder-socks-password'
    })
  }

  before(function () {
    Connection = require('../../models/Connection.js')
    router = require('../../routes/connections.js')
    originalFindAll = Connection.findAll
    originalFindOneById = Connection.findOneById
    Connection.findAll = function (callback) {
      callback(null, [storedConnection()])
    }
    Connection.findOneById = function (id, callback) {
      callback(null, storedConnection())
    }
  })

  after(function () {
    Connection.findAll = originalFindAll
    Connection.findOneById = originalFindOneById
  })

  it('GET /api/connections does not return stored passwords', function () {
    return get(router, '/api/connections').then(function (body) {
      expect(body.connections).to.have.lengthOf(1)
      expect(body.connections[0].password).to.equal('')
      expect(body.connections[0]).to.not.have.property('socksPassword')
    })
  })

  it('GET /api/connections/:_id does not return stored passwords', function () {
    return get(router, '/api/connections/connection-id').then(function (body) {
      expect(body.connection.password).to.equal('')
      expect(body.connection).to.not.have.property('socksPassword')
      expect(body.connection.socksUsername).to.equal('placeholder-socks-user')
    })
  })
})
