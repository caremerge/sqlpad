/* eslint-disable no-unused-expressions */
/* eslint-env mocha */
require('chai').should()

describe('lib/config.js', function () {
    // set any process.env variables here
    // or any process.env.args
  process.argv.push('--debug')
  process.env.SQLPAD_DEBUG = 'FALSE'
  process.env.GOOGLE_CLIENT_ID = 'google-client-id'
  var config = require('../../lib/config.js')
  var ConfigItem = require('../../models/ConfigItem.js')

  describe('#get()', function () {
    it('should get a value provided by default', function () {
      config.get('port').should.equal(80)
    })
    it('should get a value provided by environment', function () {
      config.get('googleClientId').should.equal('google-client-id')
    })
    it('cli should override env var', function () {
      config.get('debug').should.equal(true)
    })
    it('should only accept key in config items', function () {
      var fn = function () {
        config.get('non-existent-key')
      }
      fn.should.throw(Error)
    })
  })

  describe('#getAllValues', function () {
    it('should return an object', function () {
      config.getAllValues().should.exist
    })
  })

  describe('#getPublicValues', function () {
    it('should include values the client needs', function () {
      config.getPublicValues().should.include.keys('baseUrl', 'allowCsvDownload', 'editorWordWrap')
    })
    it('should omit the admin email and sensitive values', function () {
      var admin = ConfigItem.findOneByKey('admin')
      admin.cliValue = 'admin@test.com'
      admin.computeEffectiveValue()
      var values = config.getPublicValues()
      admin.cliValue = null
      admin.computeEffectiveValue()
      values.should.not.have.any.keys('admin', 'passphrase', 'googleClientId', 'googleClientSecret', 'smtpPassword')
      JSON.stringify(values).should.not.contain('admin@test.com')
    })
  })
})
