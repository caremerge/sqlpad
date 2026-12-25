/*
  Minimal stand-in for the Crate /_sql and Presto /v1/statement HTTP APIs.
  Crate results honor the last LIMIT in the statement and Presto results
  are served one row per page. `state.rowsSent` counts every row written
  to the wire so tests can check how much a driver pulled in.
*/
var http = require('http')

function lastLimit (sql) {
  var re = /limit\s+(\d+)/ig
  var match
  var found = null
  while ((match = re.exec(sql))) {
    found = parseInt(match[1], 10)
  }
  return found
}

function rowsFor (sql, available) {
  var limit = lastLimit(sql)
  return limit == null ? available : Math.min(limit, available)
}

function sendJson (res, body) {
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

function startServer (availableRows, callback) {
  var state = {rowsSent: 0}
  var statements = {}
  var nextId = 0

  var server = http.createServer(function (req, res) {
    var body = ''
    req.on('data', function (chunk) { body += chunk })
    req.on('end', function () {
      var base = 'http://127.0.0.1:' + server.address().port
      var page = req.url.match(/^\/v1\/statement\/([^/]+)\/(\d+)$/)

      if (req.method === 'DELETE') {
        res.statusCode = 204
        return res.end()
      }

      if (req.method === 'POST' && req.url.indexOf('/_sql') === 0) {
        var count = rowsFor(JSON.parse(body).stmt, availableRows)
        var rows = []
        for (var i = 0; i < count; i++) rows.push([i + 1])
        state.rowsSent += count
        return sendJson(res, {cols: ['n'], col_types: [4], rows: rows, rowcount: count})
      }

      if (req.method === 'POST' && req.url === '/v1/statement') {
        var id = 'q' + nextId++
        statements[id] = {sent: 0, total: rowsFor(body, availableRows)}
        return sendJson(res, {
          id: id,
          nextUri: base + '/v1/statement/' + id + '/1',
          infoUri: base + '/v1/query/' + id,
          stats: {state: 'QUEUED'}
        })
      }

      if (req.method === 'GET' && page && statements[page[1]]) {
        var statement = statements[page[1]]
        var columns = [{name: 'n', type: 'integer'}]
        if (statement.sent >= statement.total) {
          return sendJson(res, {id: page[1], columns: columns, stats: {state: 'FINISHED'}})
        }
        statement.sent++
        state.rowsSent++
        return sendJson(res, {
          id: page[1],
          columns: columns,
          data: [[statement.sent]],
          nextUri: base + '/v1/statement/' + page[1] + '/' + (statement.sent + 1),
          stats: {state: 'RUNNING'}
        })
      }

      res.statusCode = 404
      res.end()
    })
  })

  server.listen(0, '127.0.0.1', function () {
    callback(null, server, state)
  })
}

// Wraps an async callback so assertion errors fail the test instead of being thrown away
function settle (done, fn) {
  var settled = false
  return function () {
    if (settled) return
    settled = true
    try {
      fn.apply(null, arguments)
      done()
    } catch (err) {
      done(err)
    }
  }
}

module.exports = {
  startServer: startServer,
  settle: settle
}
