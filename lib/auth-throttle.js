/*
  In-memory attempt tracking for unauthenticated auth endpoints.

  A throttle counts attempts per key (an account email or a client address).
  Once a key reaches `limit` attempts it is refused until a delay has passed,
  and that delay doubles with every further attempt, up to `maxDelayMs`.
  Counts are forgotten once a key has been idle for `windowMs`.

  Attempts are recorded synchronously when they are allowed, before any
  password or token is checked, so concurrent requests cannot all slip
  through before the first failure is counted.
*/
var MINUTE = 60 * 1000
var SWEEP_THRESHOLD = 10000

function Throttle (options) {
  this.limit = options.limit
  this.windowMs = options.windowMs || 60 * MINUTE
  this.baseDelayMs = options.baseDelayMs || MINUTE
  this.maxDelayMs = Math.min(options.maxDelayMs || 30 * MINUTE, this.windowMs)
  this.entries = new Map()
}

Throttle.prototype._delay = function (entry, now) {
  if (entry.count < this.limit) return 0
  var delay = Math.min(this.maxDelayMs, this.baseDelayMs * Math.pow(2, entry.count - this.limit))
  return Math.max(0, entry.last + delay - now)
}

Throttle.prototype._entry = function (key, now) {
  var entry = this.entries.get(key)
  if (entry && now - entry.last > this.windowMs && !this._delay(entry, now)) {
    this.entries.delete(key)
    return undefined
  }
  return entry
}

Throttle.prototype.retryAfter = function (key, now) {
  now = now || Date.now()
  var entry = this._entry(key, now)
  return entry ? this._delay(entry, now) : 0
}

Throttle.prototype.record = function (key, now) {
  now = now || Date.now()
  if (this.entries.size >= SWEEP_THRESHOLD) {
    this.entries.forEach(function (entry, k) {
      this._entry(k, now)
    }, this)
  }
  var entry = this._entry(key, now) || {count: 0}
  entry.count++
  entry.last = now
  this.entries.set(key, entry)
}

// Undo one recorded attempt, e.g. when it turned out to be legitimate.
Throttle.prototype.release = function (key) {
  var entry = this.entries.get(key)
  if (!entry) return
  entry.count--
  if (entry.count <= 0) this.entries.delete(key)
}

Throttle.prototype.reset = function (key) {
  this.entries.delete(key)
}

/*
  Checks every [throttle, key] pair. If any is over its limit, returns the
  milliseconds until it may be tried again and records nothing. Otherwise
  records the attempt against every pair and returns 0.
*/
function attempt (checks) {
  var now = Date.now()
  var retryAfter = checks.reduce(function (max, check) {
    return Math.max(max, check[0].retryAfter(check[1], now))
  }, 0)
  if (retryAfter) return retryAfter
  checks.forEach(function (check) {
    check[0].record(check[1], now)
  })
  return 0
}

function accountKey (email) {
  return String(email || '').trim().toLowerCase()
}

function clientKey (req) {
  return req.ip
}

function sendTooManyAttempts (res, retryAfterMs) {
  res.set('Retry-After', String(Math.ceil(retryAfterMs / 1000)))
  return res.status(429).json({error: 'Too many attempts. Please try again later.'})
}

module.exports = {
  Throttle: Throttle,
  attempt: attempt,
  accountKey: accountKey,
  clientKey: clientKey,
  sendTooManyAttempts: sendTooManyAttempts,
  // password checks from sign-in and HTTP basic auth
  signIn: {
    account: new Throttle({limit: 5}),
    client: new Throttle({limit: 20})
  },
  // password reset emails sent
  passwordResetRequest: {
    account: new Throttle({limit: 3, baseDelayMs: 5 * MINUTE}),
    client: new Throttle({limit: 10, baseDelayMs: 5 * MINUTE})
  },
  // password reset id lookups and completions
  passwordReset: {
    client: new Throttle({limit: 5})
  }
}
