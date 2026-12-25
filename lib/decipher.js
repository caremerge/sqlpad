var crypto = require('crypto')
var keys = require('./keys.js')
var PREFIX = require('./cipher.js').PREFIX

function decipherCurrent (gibberish) {
  var parts = gibberish.slice(PREFIX.length).split(':')
  if (parts.length !== 3) throw new Error('Malformed encrypted value')
  var myDecipher = crypto.createDecipheriv('aes-256-gcm', keys.get().storageKey, Buffer.from(parts[0], 'hex'))
  myDecipher.setAuthTag(Buffer.from(parts[1], 'hex'))
  return myDecipher.update(parts[2], 'hex', 'utf8') + myDecipher.final('utf8')
}

// Values written before v2 used crypto.createCipher('aes256', passphrase),
// which derives key and iv with OpenSSL's EVP_BytesToKey (MD5, no salt).
// Only used to read those values so they can be re-encrypted.
function decipherLegacy (gibberish, passphrase) {
  var password = Buffer.from(passphrase, 'utf8')
  var derived = Buffer.alloc(0)
  var block = Buffer.alloc(0)
  while (derived.length < 48) {
    block = crypto.createHash('md5').update(Buffer.concat([block, password])).digest()
    derived = Buffer.concat([derived, block])
  }
  var myDecipher = crypto.createDecipheriv('aes-256-cbc', derived.slice(0, 32), derived.slice(32, 48))
  return myDecipher.update(gibberish, 'hex', 'utf8') + myDecipher.final('utf8')
}

function isCurrent (value) {
  return typeof value === 'string' && value.indexOf(PREFIX) === 0
}

function decipher (gibberish) {
  var returnValue = ''
  try {
    if (isCurrent(gibberish)) returnValue = decipherCurrent(gibberish)
  } catch (e) {
    console.error(e)
  }
  return returnValue
}

decipher.isCurrent = isCurrent
decipher.legacy = decipherLegacy

module.exports = decipher
