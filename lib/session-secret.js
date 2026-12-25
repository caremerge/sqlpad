var crypto = require('crypto')
var fs = require('fs')
var path = require('path')
var mkdirp = require('mkdirp')
var config = require('./config.js')

// Session cookies are signed with a random key stored beside the embedded
// database rather than with `passphrase`, which ships with a public default
// and is part of the config document.
module.exports = function getSessionSecret () {
  var dbPath = config.get('dbPath')
  var secretPath = path.join(dbPath, 'session-secret')
  mkdirp.sync(dbPath)

  var existing = readSecret(secretPath)
  if (existing) return existing

  var secret = crypto.randomBytes(48).toString('hex')
  try {
    fs.writeFileSync(secretPath, secret, {flag: 'wx', mode: 0o600})
  } catch (err) {
    if (err.code !== 'EEXIST') throw err
    existing = readSecret(secretPath)
    if (!existing) throw new Error('Session secret file ' + secretPath + ' is empty')
    return existing
  }
  return secret
}

function readSecret (secretPath) {
  try {
    return fs.readFileSync(secretPath, 'utf8').trim()
  } catch (err) {
    if (err.code === 'ENOENT') return null
    throw err
  }
}
