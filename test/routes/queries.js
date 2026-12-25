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

describe('routes/queries.js', function () {
  var router
  var Connection
  var Query
  var originalFindAll
  var originalFindOneById

  before(function () {
    Connection = require('../../models/Connection.js')
    Query = require('../../models/Query.js')
    router = require('../../routes/queries.js')
    originalFindAll = Connection.findAll
    originalFindOneById = Query.findOneById
    Connection.findAll = function (callback) {
      callback(null, [new Connection({
        _id: 'connection-id',
        name: 'warehouse',
        driver: 'postgres',
        host: 'localhost',
        username: 'encrypted-username',
        password: 'encrypted-password',
        useSocks: true,
        socksUsername: 'placeholder-socks-user',
        socksPassword: 'placeholder-socks-password'
      })])
    }
    Query.findOneById = function (id, callback) {
      callback(null, null)
    }
  })

  after(function () {
    Connection.findAll = originalFindAll
    Query.findOneById = originalFindOneById
  })

  describe('GET /api/queries/:_id', function () {
    it('only returns connection id, name and driver', function () {
      return get(router, '/api/queries/any-id').then(function (body) {
        expect(body.connections).to.deep.equal([{
          _id: 'connection-id',
          name: 'warehouse',
          driver: 'postgres'
        }])
      })
    })
  })
})
