var crypto = require('crypto')
var fs = require('fs')
var path = require('path')
var mkdirp = require('mkdirp')
var config = require('./config.js')

var KEYS_FILE = 'keys.json'
var KDF_ITERATIONS = 600000

var cached = null

// Random material kept next to the embedded database. storageSalt feeds the
// passphrase KDF for connection secrets; sessionSecret signs cookies and is
// independent of the passphrase.
function loadOrCreateKeyFile (dbPath) {
  var filePath = path.join(dbPath, KEYS_FILE)
  if (fs.existsSync(filePath)) {
    var existing = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    if (existing.storageSalt && existing.sessionSecret) return existing
  }
  mkdirp.sync(dbPath)
  var created = {
    storageSalt: crypto.randomBytes(16).toString('hex'),
    sessionSecret: crypto.randomBytes(32).toString('hex')
  }
  fs.writeFileSync(filePath, JSON.stringify(created), {mode: 0o600})
  return created
}

function getPassphrase () {
  var passphrase = config.get('passphrase')
  if (typeof passphrase === 'number') passphrase = String(passphrase)
  if (typeof passphrase !== 'string' || passphrase.length === 0) {
    throw new Error('A passphrase is required. Set --passphrase or SQLPAD_PASSPHRASE.')
  }
  return passphrase
}

function get () {
  var passphrase = getPassphrase()
  var dbPath = config.get('dbPath')
  if (cached && cached.passphrase === passphrase && cached.dbPath === dbPath) return cached
  var keyFile = loadOrCreateKeyFile(dbPath)
  cached = {
    passphrase: passphrase,
    dbPath: dbPath,
    storageKey: crypto.pbkdf2Sync(passphrase, Buffer.from(keyFile.storageSalt, 'hex'), KDF_ITERATIONS, 32, 'sha256'),
    sessionSecret: keyFile.sessionSecret
  }
  return cached
}

module.exports = {
  get: get,
  getPassphrase: getPassphrase
}
