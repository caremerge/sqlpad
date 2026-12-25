/* eslint-disable no-unused-expressions */
/* eslint-env mocha */
var fs = require('fs')
var path = require('path')
var expect = require('chai').expect

describe('docker/Dockerfile', function () {
  it('runs the server process as an unprivileged user', function () {
    var dockerfile = fs.readFileSync(path.join(__dirname, '../../docker/Dockerfile'), 'utf8')
    var userLine = null
    dockerfile.split(/\r?\n/).forEach(function (line) {
      var stripped = line.replace(/#.*/, '').trim()
      if (/^USER\s+/i.test(stripped)) userLine = stripped
    })
    expect(userLine, 'the image must set a non-root USER').to.be.a('string')
    expect(userLine).to.not.match(/(^|\s)root(\s|$)/i)
  })
})
