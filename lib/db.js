var path = require('path')
var Datastore = require('nedb')
var ConfigItem = require('../models/ConfigItem.js')
var config = require('./config.js')
var mkdirp = require('mkdirp')
var async = require('async')
const DB_PATH = config.get('dbPath')
const DEBUG = config.get('debug')

mkdirp.sync(path.join(DB_PATH, '/cache'))

/*
    Usage:

    db.js provides link to initialized nedb instance

    var db = require('db.js');

    // reference an nedb instance like users:
    db.users

============================================================================== */

var db = module.exports = {
  users: new Datastore({filename: path.join(DB_PATH, 'users.db')}),
  connections: new Datastore({filename: path.join(DB_PATH, 'connections.db')}),
  queries: new Datastore({filename: path.join(DB_PATH, 'queries.db')}),
  cache: new Datastore({filename: path.join(DB_PATH, 'cache.db')}),
  config: new Datastore({filename: path.join(DB_PATH, 'config.db')}),
  instances: [
    'users',
    'connections',
    'queries',
    'cache',
    'config'
  ],
  load: function (done) {
    async.series([
      function load (next) {
        async.eachSeries(db.instances, function (dbname, next) {
          if (DEBUG) console.log('Loading %s..', dbname)
          db[dbname].loadDatabase(next)
        }, next)
      },
      function migrate (next) {
        // NOTE since this depends on db.js we require during function call and NOT at top
        require('./migrate-schema.js')(next)
      },
      upgradeConnectionSecrets,
      function index (next) {
        db.users.ensureIndex({fieldName: 'email', unique: true}, next)
      },
      function index (next) {
        db.cache.ensureIndex({fieldName: 'cacheKey', unique: true}, next)
      },
      function index (next) {
        db.config.ensureIndex({fieldName: 'key', unique: true}, next)
      },
      setConfigDbValues,
      ensureAdmin,
      setAutocompaction
    ], done)
  }
}

// Re-encrypt connection credentials still stored in the pre-v2 format
// with the current storage key. Values that the configured passphrase cannot
// decrypt are left as-is and must be re-entered by an admin.
function upgradeConnectionSecrets (next) {
  var cipher = require('./cipher.js')
  var decipher = require('./decipher.js')
  db.connections.find({}, function (err, docs) {
    if (err) return next(err)
    var legacyDocs = docs.filter(function (doc) {
      return ['username', 'password'].some(function (field) {
        return doc[field] && !decipher.isCurrent(doc[field])
      })
    })
    if (!legacyDocs.length) return next()
    var passphrase = require('./keys.js').getPassphrase()
    async.eachSeries(legacyDocs, function (doc, done) {
      var changes = {}
      var unreadable = false
      ;['username', 'password'].forEach(function (field) {
        var value = doc[field]
        if (!value || decipher.isCurrent(value)) return
        try {
          changes[field] = cipher(decipher.legacy(value, passphrase))
        } catch (e) {
          unreadable = true
        }
      })
      if (unreadable) {
        console.error('Could not decrypt stored credentials for connection "' + doc.name + '" with the configured passphrase. Re-enter its username and password.')
      }
      if (!Object.keys(changes).length) return done()
      db.connections.update({_id: doc._id}, {$set: changes}, {}, done)
    }, next)
  })
}

// loop through items in the config nedb and set the dbValue cache
function setConfigDbValues (next) {
  db.config.find({}, function (err, dbItems) {
    if (err) return next(err)
    dbItems.forEach(function (item) {
      var configItem = ConfigItem.findOneByKey(item.key)
      if (configItem) configItem.setDbValue(item.value)
    })
    next()
  })
}

function ensureAdmin (next) {
  var adminEmail = config.get('admin')
  if (!adminEmail) return next()

  // if an admin was passed in the command line, check to see if a user exists with that email
  // if so, set the admin to true
  // if not, whitelist the email address.
  // Then write to console that the person should visit the signup url to finish registration.
  db.users.findOne({email: adminEmail}, function (err, user) {
    if (err) return next(err)

    if (user) {
      db.users.update({_id: user._id}, {$set: {role: 'admin'}}, {}, function (err) {
        if (err) {
          console.log('ERROR: could not make ' + adminEmail + ' an admin.')
          next(err)
        } else {
          console.log(adminEmail + ' should now have admin access.')
          next()
        }
      })
    } else {
      var newAdmin = {
        email: adminEmail,
        role: 'admin'
      }
      db.users.insert(newAdmin, function (err) {
        if (err) {
          console.log('\n/ERROR: could not make ' + adminEmail + ' an admin.')
          next(err)
        } else {
          console.log('\n' + adminEmail + ' has been whitelisted with admin access.')
          console.log('\nPlease visit http://localhost:' + config.get('port') + '/signup/ to complete registration.')
          next()
        }
      })
    }
  })
}

// Every so often compact the NeDB files
function setAutocompaction (next) {
  var tenMinutes = 1000 * 60 * 10

  db.instances.forEach(function (dbname) {
    db[dbname].persistence.setAutocompactionInterval(tenMinutes)
  })

  next()
}
