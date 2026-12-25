/* eslint-disable no-unused-expressions */
/* eslint-env mocha */
// Postgres cases expect the docker-compose postgres service (user and database "sqlpad") on 127.0.0.1:5432
var expect = require('chai').expect
var pg = require('pg')
var runQuery = require('../../lib/run-query.js')
var fakeServer = require('../helpers/fake-crate-presto.js')
var settle = fakeServer.settle

var MAX_ROWS = 4
var AVAILABLE_ROWS = 30

function pgQuery (sql, callback) {
  var client = new pg.Client({host: '127.0.0.1', port: 5432, user: 'sqlpad', database: 'sqlpad'})
  client.connect(function (err) {
    if (err) return callback(err)
    client.query(sql, function (err, result) {
      client.end()
      callback(err, result)
    })
  })
}

describe('lib/run-query.js', function () {
  this.timeout(20000)

  describe('postgres maxRows', function () {
    var connection = {
      name: 'test postgres',
      driver: 'postgres',
      host: '127.0.0.1',
      port: 5432,
      database: 'sqlpad',
      username: 'sqlpad',
      password: '',
      maxRows: MAX_ROWS,
      postgresSsl: false
    }

    before(function (done) {
      pgQuery('DROP TABLE IF EXISTS run_query_rows; CREATE TABLE run_query_rows (n int); ' +
        'INSERT INTO run_query_rows SELECT generate_series(1, ' + AVAILABLE_ROWS + ')', done)
    })

    after(function (done) {
      pgQuery('DROP TABLE IF EXISTS run_query_rows', function () { done() })
    })

    it('limits a single statement to maxRows', function (done) {
      runQuery('SELECT n FROM run_query_rows ORDER BY n', connection, settle(done, function (err, queryResult) {
        expect(err).to.not.exist
        expect(queryResult.rows).to.have.lengthOf(MAX_ROWS)
        expect(queryResult.incomplete).to.equal(true)
      }))
    })

    it('limits a multi-statement script to maxRows', function (done) {
      var sql = 'SELECT 1 AS warmup; SELECT n FROM run_query_rows ORDER BY n'
      runQuery(sql, connection, settle(done, function (err, queryResult) {
        expect(err).to.not.exist
        expect(queryResult.rows).to.have.lengthOf(MAX_ROWS)
        expect(queryResult.incomplete).to.equal(true)
      }))
    })

    it('stops a large multi-statement script at maxRows', function (done) {
      var sql = 'SELECT 1 AS warmup; SELECT generate_series(1, 5000000) AS n'
      runQuery(sql, connection, settle(done, function (err, queryResult) {
        expect(err).to.not.exist
        expect(queryResult.rows).to.have.lengthOf(MAX_ROWS)
        expect(queryResult.incomplete).to.equal(true)
      }))
    })

    it('returns a complete multi-statement script under maxRows', function (done) {
      runQuery('SELECT 1 AS a; SELECT 2 AS b', connection, settle(done, function (err, queryResult) {
        expect(err).to.not.exist
        expect(queryResult.rows).to.have.lengthOf(2)
        expect(queryResult.incomplete).to.equal(false)
      }))
    })
  })

  describe('crate and presto maxRows', function () {
    var server
    var state

    before(function (done) {
      fakeServer.startServer(AVAILABLE_ROWS, function (err, started, serverState) {
        server = started
        state = serverState
        done(err)
      })
    })

    after(function (done) {
      server.close(done)
    })

    beforeEach(function () {
      state.rowsSent = 0
    })

    function crateConnection () {
      return {name: 'test crate', driver: 'crate', host: '127.0.0.1', port: server.address().port, maxRows: MAX_ROWS}
    }

    it('limits crate rows requested from the server', function (done) {
      runQuery('SELECT n FROM series LIMIT 1000;', crateConnection(), settle(done, function (err, queryResult) {
        expect(err).to.not.exist
        expect(queryResult.rows).to.have.lengthOf(MAX_ROWS)
        expect(queryResult.incomplete).to.equal(true)
        expect(state.rowsSent).to.equal(MAX_ROWS + 1)
      }))
    })

    it('limits crate queries that end in a line comment', function (done) {
      runQuery('-- series\nSELECT n FROM series -- all of it', crateConnection(), settle(done, function (err, queryResult) {
        expect(err).to.not.exist
        expect(queryResult.rows).to.have.lengthOf(MAX_ROWS)
        expect(state.rowsSent).to.equal(MAX_ROWS + 1)
      }))
    })

    it('rejects crate RETURNING statements', function (done) {
      var sql = 'INSERT INTO copy (n) (SELECT n FROM series) RETURNING n'
      runQuery(sql, crateConnection(), settle(done, function (err, queryResult) {
        expect(err).to.exist
        expect(queryResult.rows).to.have.lengthOf(0)
        expect(state.rowsSent).to.equal(0)
      }))
    })

    it('stops fetching presto pages once maxRows is exceeded', function (done) {
      var connection = {
        name: 'test presto',
        driver: 'presto',
        host: '127.0.0.1',
        port: server.address().port,
        username: 'sqlpad',
        prestoCatalog: 'catalog',
        prestoSchema: 'schema',
        maxRows: MAX_ROWS
      }
      runQuery('SELECT n FROM series', connection, settle(done, function (err, queryResult) {
        expect(err).to.not.exist
        expect(queryResult.rows).to.have.lengthOf(MAX_ROWS)
        expect(queryResult.incomplete).to.equal(true)
        expect(state.rowsSent).to.equal(MAX_ROWS + 1)
      }))
    })
  })
})
