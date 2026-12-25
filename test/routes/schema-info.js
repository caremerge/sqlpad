/* eslint-disable no-unused-expressions */
/* eslint-env mocha */
// Expects the docker-compose postgres service (user and database "sqlpad") on 127.0.0.1:5432
var http = require('http')
var async = require('async')
var express = require('express')
var passport = require('passport')
var expect = require('chai').expect
var pg = require('pg')
var Connection = require('../../models/Connection.js')
var User = require('../../models/User.js')
var ConfigItem = require('../../models/ConfigItem.js')
var cipher = require('../../lib/cipher.js')
var db = require('../../lib/db.js')
var settle = require('../helpers/fake-crate-presto.js').settle

require('../../middleware/passport.js')

var MAX_ROWS = 4
var TABLE_COUNT = 10
var EMAIL = 'schema-info-editor@example.com'
var PASSWORD = 'placeholder-password'
var DATABASE = 'sqlpad_schema_info_test'

function pgQuery (database, sql, callback) {
  var client = new pg.Client({host: '127.0.0.1', port: 5432, user: 'sqlpad', database: database})
  client.connect(function (err) {
    if (err) return callback(err)
    client.query(sql, function (err, result) {
      client.end()
      callback(err, result)
    })
  })
}

function countColumns (tree) {
  var total = 0
  Object.keys(tree).forEach(function (schema) {
    Object.keys(tree[schema]).forEach(function (table) {
      total += tree[schema][table].length
    })
  })
  return total
}

describe('routes/schema-info.js', function () {
  this.timeout(20000)
  var maxRowsItem = ConfigItem.findOneByKey('queryResultMaxRows')
  var previousMaxRows
  var api
  var connection

  before(function (done) {
    previousMaxRows = maxRowsItem.dbValue
    maxRowsItem.setDbValue(MAX_ROWS)
    var createTables = []
    for (var i = 0; i < TABLE_COUNT; i++) {
      createTables.push('CREATE TABLE table_' + i + ' (col_' + i + ' int)')
    }
    async.series([
      db.load,
      function (next) { db.users.remove({email: EMAIL}, {multi: true}, next) },
      function (next) { pgQuery('sqlpad', 'DROP DATABASE IF EXISTS ' + DATABASE, next) },
      function (next) { pgQuery('sqlpad', 'CREATE DATABASE ' + DATABASE, next) },
      function (next) { pgQuery(DATABASE, createTables.join(';'), next) },
      function (next) { new User({email: EMAIL, role: 'editor', password: PASSWORD}).save(next) },
      function (next) {
        new Connection({
          name: 'schema info postgres',
          driver: 'postgres',
          host: '127.0.0.1',
          port: 5432,
          database: DATABASE,
          username: cipher('sqlpad'),
          password: cipher(''),
          postgresSsl: false
        }).save(function (err, saved) {
          connection = saved
          next(err)
        })
      },
      function (next) {
        var app = express()
        app.use(passport.initialize())
        app.use(require('../../routes/schema-info.js'))
        api = http.createServer(app).listen(0, '127.0.0.1', next)
      }
    ], done)
  })

  after(function (done) {
    maxRowsItem.setDbValue(previousMaxRows)
    if (api) api.close()
    pgQuery('sqlpad', 'DROP DATABASE IF EXISTS ' + DATABASE, function () { done() })
  })

  it('limits a schema reload to queryResultMaxRows', function (done) {
    http.get({
      host: '127.0.0.1',
      port: api.address().port,
      path: '/api/schema-info/' + connection._id + '?reload=true',
      headers: {Authorization: 'Basic ' + Buffer.from(EMAIL + ':' + PASSWORD).toString('base64')}
    }, function (res) {
      var body = ''
      res.on('data', function (chunk) { body += chunk })
      res.on('end', settle(done, function () {
        var parsed = JSON.parse(body)
        expect(res.statusCode).to.equal(200)
        expect(parsed.error).to.not.exist
        expect(countColumns(parsed.schemaInfo)).to.equal(MAX_ROWS)
      }))
    }).on('error', done)
  })
})
