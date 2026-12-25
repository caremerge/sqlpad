var crypto = require('crypto')
var fs = require('fs')
var path = require('path')
var minimist = require('minimist')
var argv = minimist(process.argv.slice(2))
var packageJson = require('../package.json')
var userHome = (process.platform === 'win32' ? process.env.USERPROFILE : process.env.HOME)
var savedCliFilePath = path.join(userHome, '.sqlpadrc')

// The saved args may include the passphrase and smtp password,
// so the file must only ever be readable by its owner.
// Contents go to a freshly created 0600 temp file that is renamed into place,
// so an existing file's looser mode (or a symlink at that path) is never reused.
function saveCliArgs (filePath, args) {
  var tmpPath = path.join(
    path.dirname(filePath),
    '.sqlpadrc.' + process.pid + '.' + crypto.randomBytes(6).toString('hex') + '.tmp'
  )
  var fd = fs.openSync(tmpPath, 'wx', 0o600)
  try {
    try {
      fs.fchmodSync(fd, 0o600)
      if (process.platform !== 'win32' && (fs.fstatSync(fd).mode & 0o077) !== 0) {
        throw new Error('could not restrict ' + filePath + ' to owner-only access')
      }
      fs.writeFileSync(fd, JSON.stringify(args, null, 2))
    } finally {
      fs.closeSync(fd)
    }
    fs.renameSync(tmpPath, filePath)
  } catch (err) {
    try {
      fs.unlinkSync(tmpPath)
    } catch (unlinkErr) {}
    throw err
  }
}

// If version is requested show version then exit
if (argv.v || argv.version) {
  console.log('SQLPad version ' + packageJson.version)
  process.exit()
}

// if --save was passed in via cli, we should save the cli args
// this file is a simple key/value object where key is the config item key
if (argv.save) {
  try {
    saveCliArgs(savedCliFilePath, argv)
  } catch (err) {
    console.error('Unable to save your configuration: ' + err.message)
    process.exit(1)
  }
  console.log('Saving your configuration.')
  console.log('Next time just run \'sqlpad\' and this config will be loaded.')
}

// if --forget was passed in via cli we should remove the saved cli args file
if (argv.forget) {
  if (fs.existsSync(savedCliFilePath)) {
    fs.unlinkSync(savedCliFilePath)
    console.log('Previous configuration removed.')
  } else {
    console.log('No previous configuration saved. Maybe it was a different user?')
  }
  console.log('Exiting...')
  process.exit()
}

// If help is requested show help
if (argv.h || argv.help) {
  var helpText = fs.readFileSync(path.join(__dirname, '/../resources/help.txt'), {encoding: 'utf8'})
  console.log(helpText)
  process.exit()
}
