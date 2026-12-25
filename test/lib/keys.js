/* eslint-env mocha */
var expect = require('chai').expect
var fs = require('fs')
var os = require('os')
var path = require('path')

var PASSPHRASE = 'placeholder-passphrase'
// crypto.createCipher('aes256', PASSPHRASE) output for 'placeholder-db-password'
var PRE_V2_VALUE = 'da80249cf4e75a95b420792a37a1532764519c576302750e8147218f8eb6700c'

// Required lazily so test/lib/config.js can set process.argv before config items are parsed
var ConfigItem
var restoreFns = []

function setConfigValue (key, value) {
  var item = ConfigItem.findOneByKey(key)
  var previous = item.cliValue
  item.cliValue = value
  item.computeEffectiveValue()
  restoreFns.push(function () {
    item.cliValue = previous
    item.computeEffectiveValue()
  })
}

function tempDir () {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sqlpad-keys-'))
}

describe('lib/keys.js', function () {
  var keys

  before(function () {
    ConfigItem = require('../../models/ConfigItem.js')
    keys = require('../../lib/keys.js')
  })

  afterEach(function () {
    while (restoreFns.length) restoreFns.pop()()
  })

  it('refuses to provide keys without a passphrase', function () {
    setConfigValue('passphrase', '')
    setConfigValue('dbPath', tempDir())
    expect(keys.get).to.throw(/passphrase is required/)
  })

  it('keeps the session secret stable for a data directory', function () {
    var dir = tempDir()
    setConfigValue('passphrase', PASSPHRASE)
    setConfigValue('dbPath', dir)
    var secret = keys.get().sessionSecret
    expect(secret).to.match(/^[0-9a-f]{64}$/)
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'keys.json'), 'utf8')).sessionSecret).to.equal(secret)
  })

  it('does not derive the session secret from the passphrase', function () {
    setConfigValue('passphrase', PASSPHRASE)
    setConfigValue('dbPath', tempDir())
    var first = keys.get().sessionSecret
    setConfigValue('dbPath', tempDir())
    expect(keys.get().sessionSecret).to.not.equal(first)
    expect(first).to.not.contain(PASSPHRASE)
  })
})

describe('lib/cipher.js and lib/decipher.js', function () {
  var cipher
  var decipher

  before(function () {
    ConfigItem = require('../../models/ConfigItem.js')
    cipher = require('../../lib/cipher.js')
    decipher = require('../../lib/decipher.js')
  })

  beforeEach(function () {
    setConfigValue('passphrase', PASSPHRASE)
    setConfigValue('dbPath', tempDir())
  })

  afterEach(function () {
    while (restoreFns.length) restoreFns.pop()()
  })

  it('round-trips a value', function () {
    expect(decipher(cipher('placeholder-db-password'))).to.equal('placeholder-db-password')
  })

  it('uses a fresh iv for each value', function () {
    expect(cipher('placeholder-db-password')).to.not.equal(cipher('placeholder-db-password'))
  })

  it('cannot be decrypted with the passphrase alone', function () {
    var value = cipher('placeholder-db-password')
    setConfigValue('dbPath', tempDir())
    expect(decipher(value)).to.equal('')
  })

  it('does not read pre-v2 values directly', function () {
    expect(decipher(PRE_V2_VALUE)).to.equal('')
  })

  it('reads pre-v2 values for re-encryption', function () {
    expect(decipher.legacy(PRE_V2_VALUE, PASSPHRASE)).to.equal('placeholder-db-password')
  })
})
