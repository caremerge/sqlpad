var crypto = require('crypto')
var keys = require('./keys.js')

var algorithm = 'aes-256-gcm'
var PREFIX = 'v2:'

function cipher (text) {
  var iv = crypto.randomBytes(12)
  var myCipher = crypto.createCipheriv(algorithm, keys.get().storageKey, iv)
  var encrypted = myCipher.update(text, 'utf8', 'hex') + myCipher.final('hex')
  var tag = myCipher.getAuthTag()
  return PREFIX + iv.toString('hex') + ':' + tag.toString('hex') + ':' + encrypted
}

cipher.PREFIX = PREFIX

module.exports = cipher
