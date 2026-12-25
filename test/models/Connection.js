/* eslint-env mocha */
var expect = require('chai').expect
var should = require('chai').should()
var Connection = require('../../models/Connection.js')
var cipher = require('../../lib/cipher.js')

describe('models/Connection.js serializers', function () {
  var connection = new Connection({
    _id: 'connection-id',
    driver: 'postgres',
    name: 'test connection',
    host: 'localhost',
    username: cipher('username'),
    password: cipher('password'),
    postgresCert: '/path/to/cert',
    useSocks: true,
    socksUsername: 'socks-username',
    socksPassword: cipher('socks-password')
  })

  it('.toSummaryJSON() only returns id, name and driver', function () {
    expect(connection.toSummaryJSON()).to.deep.equal({
      _id: 'connection-id',
      name: 'test connection',
      driver: 'postgres'
    })
  })

  it('.toAdminJSON() decrypts username and blanks secrets', function () {
    var json = connection.toAdminJSON()
    expect(json.username).to.equal('username')
    expect(json.password).to.equal('')
    expect(json.socksPassword).to.equal('')
    expect(json.postgresCert).to.equal('/path/to/cert')
    expect(connection.password).to.equal(cipher('password'))
  })

  it('.toJSONForUser() only returns the summary to non-admins', function () {
    expect(connection.toJSONForUser({role: 'editor'})).to.deep.equal(connection.toSummaryJSON())
    expect(connection.toJSONForUser(undefined)).to.deep.equal(connection.toSummaryJSON())
    expect(connection.toJSONForUser({role: 'admin'})).to.deep.equal(connection.toAdminJSON())
  })
})

describe('models/Connection.js', function () {
  var testConnection

  before(function before (done) {
    Connection._removeAll(done)
  })

  describe('.findAll() with no connections', function () {
    it('should return an empty array', function (done) {
      Connection.findAll(function (err, connections) {
        should.not.exist(err)
        connections.should.have.lengthOf(0)
        done()
      })
    })
  })

  describe('new Connection', function () {
    it('should save without error', function (done) {
      testConnection = new Connection({
        driver: 'postgres',
        name: 'test connection',
        host: 'localhost',
        database: 'testdb',
        username: 'username',
        password: 'password'
      })
      testConnection.save(function (err, newConnection) {
        should.not.exist(err)
        expect(newConnection).to.be.an.instanceof(Connection)
        should.exist(newConnection._id)
        testConnection = newConnection
        done()
      })
    })
  })

  describe('.findOneById()', function () {
    it('should return requested connection', function (done) {
      Connection.findOneById(testConnection._id, function (err, connection) {
        should.not.exist(err)
        expect(connection).to.be.an.instanceof(Connection)
        expect(connection._id).to.equal(testConnection._id)
        done()
      })
    })
  })

  describe('.findAll()', function () {
    it('should return all connections', function (done) {
      Connection.findAll(function (err, connections) {
        should.not.exist(err)
        connections.should.have.lengthOf(1)
        expect(connections[0]).to.be.an.instanceof(Connection)
        done()
      })
    })
  })

  describe('.removeOneById()', function () {
    it('should remove the connection', function (done) {
      Connection.removeOneById(testConnection._id, function (err) {
        should.not.exist(err)
        Connection.findAll(function (err, connections) {
          should.not.exist(err)
          connections.should.have.lengthOf(0)
          done()
        })
      })
    })
  })
})
