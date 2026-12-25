var Joi = require('joi')
var crypto = require('crypto')
var db = require('../lib/db.js')
var bcrypt = require('bcrypt-nodejs')
var _ = require('lodash')

var schema = {
  _id: Joi.string().optional(), // will be auto-gen by nedb
  email: Joi.string().required(),
  role: Joi.string().lowercase().allow('admin', 'editor', 'viewer'),
  passwordResetId: Joi.string().guid().optional().empty(''),
  // single-use secret required to set the first password of a user created before signup
  signupToken: Joi.string().optional().empty(''),
  signupTokenExpires: Joi.date().optional(),
  passhash: Joi.string().optional(), // may not exist if user hasn't signed up yet
  password: Joi.string().optional().strip(),
  createdDate: Joi.date().default(new Date(), 'time of creation'),
  modifiedDate: Joi.date().default(new Date(), 'time of modification'),
  signupDate: Joi.date().optional()
}

var User = function User (data) {
  this._id = data._id
  this.email = data.email
  this.role = data.role
  this.passwordResetId = data.passwordResetId
  this.signupToken = data.signupToken
  this.signupTokenExpires = data.signupTokenExpires
  this.passhash = data.passhash
  this.password = data.password
  this.createdDate = data.createdDate
  this.modifiedDate = data.modifiedDate
  this.signupDate = data.signupDate
}

User.prototype.save = function UserSave (callback) {
  var self = this
  this.modifiedDate = new Date()

  // if user has password set, we need to hash it before saving
  if (this.password) {
    bcrypt.hash(this.password, null, null, function (err, hash) {
      if (err) return callback(err)
      self.passhash = hash
      validateAndSave()
    })
  } else {
    validateAndSave()
  }

  function validateAndSave () {
    var joiResult = Joi.validate(self, schema)
    if (joiResult.error) return callback(joiResult.error)
    db.users.update({email: self.email}, joiResult.value, {upsert: true}, function (err) {
      if (err) return callback(err)
      User.findOneByEmail(self.email, function (err, foundUser) {
        if (err || !foundUser) return callback(err)
        self = _.merge(self, foundUser)
        callback(err, foundUser)
      })
    })
  }
}

// callback receives (err, isMatch). isMatch is boolean
User.prototype.comparePasswordToHash = function comparePasswordToHash (password, callback) {
  bcrypt.compare(password, this.passhash, callback)
}

// Sets a new signup token. Without ttlMs the token does not expire.
// Call save() afterwards to persist it.
User.prototype.issueSignupToken = function issueSignupToken (ttlMs) {
  this.signupToken = crypto.randomBytes(32).toString('hex')
  this.signupTokenExpires = ttlMs ? new Date(Date.now() + ttlMs) : undefined
  return this.signupToken
}

User.prototype.signupTokenExpired = function signupTokenExpired () {
  return Boolean(this.signupTokenExpires && new Date(this.signupTokenExpires) <= new Date())
}

// Sets the first password of a user that has not signed up yet.
// Succeeds only if signupToken matches the unexpired token stored for that email,
// and consumes the token so it cannot be used again.
// callback receives (err, completed). completed is boolean
User.completeSignup = function UserCompleteSignup (email, signupToken, password, callback) {
  if (typeof email !== 'string' || typeof signupToken !== 'string' || !signupToken ||
    typeof password !== 'string' || !password) {
    return callback(null, false)
  }
  db.users.findOne({email: email}, function (err, doc) {
    if (err) return callback(err)
    if (!doc || doc.passhash || typeof doc.signupToken !== 'string') return callback(null, false)
    var user = new User(doc)
    if (user.signupTokenExpired()) return callback(null, false)
    var expected = Buffer.from(doc.signupToken)
    var provided = Buffer.from(signupToken)
    if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) {
      return callback(null, false)
    }
    bcrypt.hash(password, null, null, function (err, hash) {
      if (err) return callback(err)
      var now = new Date()
      // Only the request that still finds this exact token unused may set the password
      db.users.update(
        {_id: doc._id, signupToken: doc.signupToken, passhash: {$exists: false}},
        {
          $set: {passhash: hash, signupDate: now, modifiedDate: now},
          $unset: {signupToken: true, signupTokenExpires: true}
        },
        {},
        function (err, numReplaced) {
          if (err) return callback(err)
          callback(null, numReplaced === 1)
        }
      )
    })
  })
}

/*  Query methods
============================================================================== */

User.findOneByEmail = function UserFindByEmail (email, callback) {
  db.users.findOne({email: email}).exec(function (err, doc) {
    if (err) return callback(err)
    if (!doc) return callback()
    return callback(err, new User(doc))
  })
}

User.findOneById = function UserFindOneById (id, callback) {
  db.users.findOne({_id: id}).exec(function (err, doc) {
    if (err) return callback(err)
    if (!doc) return callback()
    return callback(err, new User(doc))
  })
}

User.findOneByPasswordResetId = function UserFindOneByPasswordResetId (id, callback) {
  db.users.findOne({passwordResetId: id}).exec(function (err, doc) {
    if (err) return callback(err)
    if (!doc) return callback()
    return callback(err, new User(doc))
  })
}

User.findAll = function UserFindAll (callback) {
  db.users.find({}, { password: 0, passhash: 0, signupToken: 0 }).sort({email: 1}).exec(function (err, docs) {
    if (err) return callback(err)
    var users = docs.map(function (doc) {
      return new User(doc)
    })
    callback(err, users)
  })
}

User.adminRegistrationOpen = function (callback) {
  // NOTE: previously open admin filter contained
  // createdDate: {$lte: new Date()}
  // (unsure why this was originally checked)
  db.users.findOne({role: 'admin'}, function (err, doc) {
    callback(err, (!doc))
  })
}

User.removeOneById = function UserRemoveOneById (id, callback) {
  db.users.remove({_id: id}, callback)
}

User._removeAll = function _removeAllUsers (callback) {
  db.users.remove({}, {multi: true}, callback)
}

module.exports = User
