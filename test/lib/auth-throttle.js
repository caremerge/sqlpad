/* eslint-env mocha */
var expect = require('chai').expect
var authThrottle = require('../../lib/auth-throttle.js')
var Throttle = authThrottle.Throttle

var MINUTE = 60 * 1000

describe('lib/auth-throttle.js', function () {
  describe('Throttle', function () {
    it('allows attempts up to the limit', function () {
      var throttle = new Throttle({limit: 3})
      var now = Date.now()
      for (var i = 0; i < 2; i++) throttle.record('a', now)
      expect(throttle.retryAfter('a', now)).to.equal(0)
      throttle.record('a', now)
      expect(throttle.retryAfter('a', now)).to.equal(MINUTE)
    })

    it('doubles the delay with each further attempt', function () {
      var throttle = new Throttle({limit: 1, baseDelayMs: MINUTE, maxDelayMs: 4 * MINUTE})
      var now = Date.now()
      var delays = []
      for (var i = 0; i < 5; i++) {
        throttle.record('a', now)
        delays.push(throttle.retryAfter('a', now))
      }
      expect(delays).to.deep.equal([MINUTE, 2 * MINUTE, 4 * MINUTE, 4 * MINUTE, 4 * MINUTE])
    })

    it('tracks keys independently', function () {
      var throttle = new Throttle({limit: 1})
      var now = Date.now()
      throttle.record('a', now)
      expect(throttle.retryAfter('a', now)).to.be.above(0)
      expect(throttle.retryAfter('b', now)).to.equal(0)
    })

    it('forgets a key once the delay and window have passed', function () {
      var throttle = new Throttle({limit: 1, windowMs: 10 * MINUTE})
      var now = Date.now()
      throttle.record('a', now)
      expect(throttle.retryAfter('a', now + MINUTE)).to.equal(0)
      throttle.record('a', now + MINUTE)
      expect(throttle.retryAfter('a', now + MINUTE)).to.equal(2 * MINUTE)
      expect(throttle.retryAfter('a', now + 12 * MINUTE)).to.equal(0)
      throttle.record('a', now + 12 * MINUTE)
      expect(throttle.retryAfter('a', now + 12 * MINUTE)).to.equal(MINUTE)
    })

    it('release and reset undo recorded attempts', function () {
      var throttle = new Throttle({limit: 2})
      throttle.record('a')
      throttle.record('a')
      expect(throttle.retryAfter('a')).to.be.above(0)
      throttle.release('a')
      expect(throttle.retryAfter('a')).to.equal(0)
      throttle.record('a')
      throttle.reset('a')
      throttle.record('a')
      expect(throttle.retryAfter('a')).to.equal(0)
    })
  })

  describe('attempt()', function () {
    it('records nothing when any check is over its limit', function () {
      var strict = new Throttle({limit: 1})
      var loose = new Throttle({limit: 5})
      expect(authThrottle.attempt([[strict, 'a'], [loose, 'b']])).to.equal(0)
      expect(authThrottle.attempt([[strict, 'a'], [loose, 'b']])).to.be.above(0)
      expect(loose.entries.get('b').count).to.equal(1)
    })
  })

  describe('accountKey()', function () {
    it('ignores case and surrounding whitespace', function () {
      expect(authThrottle.accountKey(' User@Test.com ')).to.equal(authThrottle.accountKey('user@test.com'))
    })
  })
})
