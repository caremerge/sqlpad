var ConfigItem = require('../models/ConfigItem.js')
var config = require('../lib/config.js')
var router = require('express').Router()
var mustBeAdmin = require('../middleware/must-be-admin.js')
var mustBeAuthenticated = require('../middleware/must-be-authenticated.js')
var _ = require('lodash')

router.get('/api/config', mustBeAuthenticated, mustBeAdmin, function (req, res) {
  return res.json({
    config: config.getMaskedValues()
  })
})

router.get('/api/config-items', mustBeAdmin, function (req, res) {
  var configItems = _.cloneDeep(ConfigItem.findAll())
  configItems = configItems.map(function (item) {
    if (item.sensitive && item.interface === 'env') {
      item.effectiveValue = config.maskValue(item.effectiveValue)
      item.dbValue = config.maskValue(item.dbValue)
      item.default = config.maskValue(item.default)
      item.envValue = config.maskValue(item.envValue)
      item.cliValue = config.maskValue(item.cliValue)
      item.savedCliValue = config.maskValue(item.savedCliValue)
    }
    return item
  })
  return res.json({
    configItems: configItems
  })
})

router.post('/api/config-values/:key', mustBeAdmin, function (req, res) {
  var key = req.params.key
  var value = req.body.value
  var configItem = ConfigItem.findOneByKey(key)
  configItem.setDbValue(value)
  configItem.save(function (err) {
    if (err) {
      console.error(err)
      return res.json({
        error: 'Problem saving config value'
      })
    }
    return res.json({})
  })
})

module.exports = router
