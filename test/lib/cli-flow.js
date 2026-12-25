/* eslint-env mocha */
var childProcess = require('child_process')
var fs = require('fs')
var os = require('os')
var path = require('path')
var expect = require('chai').expect

var repoRoot = path.join(__dirname, '../..')
var cliFlow = path.join(repoRoot, 'lib/cli-flow.js')
var isWindows = process.platform === 'win32'

function homeEnv (home) {
  var env = Object.assign({}, process.env, {HOME: home, USERPROFILE: home})
  delete env.SQLPAD_PASSPHRASE
  delete env.SQLPAD_SMTP_PASSWORD
  return env
}

function save (home, umask) {
  var previousUmask = process.umask(umask)
  try {
    childProcess.execFileSync(process.execPath, [
      cliFlow,
      '--save',
      '--passphrase', 'test-passphrase',
      '--smtp-password', 'test-smtp-password',
      '--port', '3000'
    ], {cwd: repoRoot, env: homeEnv(home), stdio: 'pipe'})
  } finally {
    process.umask(previousUmask)
  }
}

function mode (filePath) {
  return fs.statSync(filePath).mode & 0o777
}

describe('lib/cli-flow.js --save', function () {
  var home
  var rcPath

  this.timeout(10000)

  beforeEach(function () {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'sqlpad-save-'))
    rcPath = path.join(home, '.sqlpadrc')
  })

  afterEach(function () {
    fs.readdirSync(home).forEach(function (name) {
      fs.unlinkSync(path.join(home, name))
    })
    fs.rmdirSync(home)
  })

  it('saves args that config loads on the next start', function () {
    save(home, 0o022)
    var script = [
      "var config = require('./lib/config')",
      "process.stdout.write(JSON.stringify([config.get('passphrase'), config.get('smtpPassword'), config.get('port')]))"
    ].join('\n')
    var out = childProcess.execFileSync(process.execPath, ['-e', script], {
      cwd: repoRoot,
      env: homeEnv(home),
      encoding: 'utf8'
    })
    expect(JSON.parse(out)).to.deep.equal(['test-passphrase', 'test-smtp-password', 3000])
    expect(fs.readdirSync(home)).to.deep.equal(['.sqlpadrc'])
  })

  if (isWindows) return

  it('writes the saved file owner-only regardless of umask', function () {
    save(home, 0o000)
    expect(mode(rcPath)).to.equal(0o600)
  })

  it('tightens a previously saved world-readable file', function () {
    fs.writeFileSync(rcPath, '{}', {mode: 0o644})
    fs.chmodSync(rcPath, 0o644)
    save(home, 0o022)
    expect(mode(rcPath)).to.equal(0o600)
  })

  it('replaces a symlink instead of writing through it', function () {
    var linkTarget = path.join(home, 'linked-target')
    fs.writeFileSync(linkTarget, '{}')
    fs.chmodSync(linkTarget, 0o644)
    fs.symlinkSync(linkTarget, rcPath)
    save(home, 0o022)
    expect(fs.lstatSync(rcPath).isSymbolicLink()).to.equal(false)
    expect(mode(rcPath)).to.equal(0o600)
    expect(fs.readFileSync(linkTarget, 'utf8')).to.equal('{}')
  })
})
