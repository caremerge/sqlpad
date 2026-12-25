/* eslint-env mocha */
var fs = require('fs')
var os = require('os')
var path = require('path')
var expect = require('chai').expect
// var should = require('chai').should()
var config = require('../../lib/config.js')
var Cache = require('../../models/Cache.js')

var CACHE_DIR = path.resolve(config.get('dbPath'), 'cache')
var queryResult = {fields: ['total'], rows: [{total: 'cell-value'}]}

describe('models/Cache.js result files', function () {
  var outsideDir

  before(function () {
    outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sqlpad-cache-test-'))
  })

  after(function () {
    fs.readdirSync(outsideDir).forEach(function (file) {
      fs.unlinkSync(path.join(outsideDir, file))
    })
    fs.rmdirSync(outsideDir)
  })

  function writeFiles (cache, callback) {
    cache.writeXlsx(queryResult, function () {
      cache.writeCsv(queryResult, callback)
    })
  }

  it('writes csv and xlsx inside the cache directory', function (done) {
    var cache = new Cache({cacheKey: 'cache-test-key'})
    writeFiles(cache, function () {
      expect(path.dirname(cache.csvFilePath())).to.equal(CACHE_DIR)
      expect(path.dirname(cache.xlsxFilePath())).to.equal(CACHE_DIR)
      expect(fs.readFileSync(cache.csvFilePath(), 'utf8')).to.contain('cell-value')
      expect(fs.existsSync(cache.xlsxFilePath())).to.equal(true)
      cache.removeFiles()
      done()
    })
  })

  it('does not write files for cache keys that leave the cache directory', function (done) {
    var relativeKey = path.relative(CACHE_DIR, path.join(outsideDir, 'relative'))
    var cacheKeys = [
      relativeKey,
      'nested/' + relativeKey,
      path.join(outsideDir, 'absolute'),
      'nested/name'
    ]
    var remaining = cacheKeys.length
    cacheKeys.forEach(function (cacheKey) {
      var cache = new Cache({cacheKey: cacheKey})
      expect(cache.csvFilePath()).to.equal(null)
      expect(cache.xlsxFilePath()).to.equal(null)
      writeFiles(cache, function () {
        remaining--
        if (remaining === 0) {
          expect(fs.readdirSync(outsideDir)).to.deep.equal([])
          done()
        }
      })
    })
  })
})

describe.skip('models/Cache.js', function () {
  before(function before (done) {
    Cache.removeAll(done)
  })

  describe('new Cache', function () {
    it('should save without error', function (done) {
      done()
    })
  })

  describe('.findOneByCacheKey', function () {
    it('should get the cache item requested', function (done) {
      done()
    })
  })

  describe('.findExpired()', function () {
    it('should find expired cache items', function (done) {
      done()
    })
  })

  describe('.removeExpired()', function () {
    it('should remove expired items', function (done) {
      done()
    })
  })

  /*
  should.not.exist(err);
  connections.should.have.lengthOf(0);
  should.not.exist(err);
  expect(newConnection).to.be.an.instanceof(Connection);
  should.exist(newConnection._id);
  expect(connection._id).to.equal(testConnection._id);
  */
})
