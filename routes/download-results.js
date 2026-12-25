var fs = require('fs')
var router = require('express').Router()
var config = require('../lib/config.js')
var Cache = require('../models/Cache.js')
var mustBeAuthenticatedOrChartLink = require('../middleware/must-be-authenticated-or-chart-link-noauth.js')

function sendCachedResultFile (extension, contentType, getFilePath) {
  return function (req, res, next) {
    if (!config.get('allowCsvDownload')) {
      return next(new Error('Result downloads are disabled'))
    }
    Cache.findOneByCacheKey(req.params.cacheKey, function (err, cache) {
      if (err) {
        console.error(err)
        return next(err)
      }
      // Only query result caches carry an expiration; schema caches never qualify
      if (!cache || !cache.expiration || new Date(cache.expiration) <= new Date()) {
        return next(new Error('Cache not found'))
      }
      var stream = fs.createReadStream(getFilePath(cache))
      stream.on('error', function (err) {
        console.error(err)
        next(new Error('Cache not found'))
      })
      stream.on('open', function () {
        var filename = cache.queryName + extension
        res.setHeader('Content-disposition', 'attachment; filename="' + encodeURIComponent(filename) + '"')
        res.setHeader('Content-Type', contentType)
        stream.pipe(res)
      })
    })
  }
}

router.get(
  '/download-results/:cacheKey.csv',
  mustBeAuthenticatedOrChartLink,
  sendCachedResultFile('.csv', 'text/csv', function (cache) {
    return cache.csvFilePath()
  })
)

router.get(
  '/download-results/:cacheKey.xlsx',
  mustBeAuthenticatedOrChartLink,
  sendCachedResultFile('.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', function (cache) {
    return cache.xlsxFilePath()
  })
)

module.exports = router
