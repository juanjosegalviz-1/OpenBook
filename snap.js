/* snap.js - classic script, no dependencies.
 *
 * window.snapUnderline(slot, start, end)
 *   slot  : .sn-page element, .sn-text-layer element, the notes.js slot
 *           object ({ wrap, textLayer, num }) or a page number.
 *   start : { x, y } in client CSS pixels.
 *   end   : { x, y } in client CSS pixels.
 * Returns null, or { rects, text }:
 *   rects - [[x, y, w, h]] normalized to the page wrapper, same format
 *           and precision as mergeLineRects() in notes.js.
 *   text  - complete words closest to the stroke, read left to right.
 */
(function () {
  'use strict'

  var PAGE = '.sn-page'
  var LAYER = '.sn-text-layer'
  var CJK = /[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/
  var CLOSE_PUNCT = /^[.,;:!?…)\]}»”%"]+$/
  var OPEN_PUNCT = /^[({\[«“‘"]+$/

  function isElement(value) {
    return !!value && value.nodeType === 1
  }

  function round4(value) {
    return Math.round(value * 10000) / 10000
  }

  function median(values) {
    if (!values.length) return 0
    var sorted = values.slice().sort(function (a, b) { return a - b })
    var middle = sorted.length >> 1
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
  }

  function readPoint(point) {
    if (!point) return null
    var x
    var y
    if (Object.prototype.toString.call(point) === '[object Array]') {
      x = Number(point[0])
      y = Number(point[1])
    } else {
      x = Number(point.x)
      y = Number(point.y)
    }
    if (!isFinite(x) || !isFinite(y)) return null
    return { x: x, y: y }
  }

  function resolveSlot(slot) {
    var wrap = null
    var layer = null

    function adopt(node) {
      if (!isElement(node)) return
      if (node.classList.contains('sn-text-layer')) {
        layer = node
        wrap = node.closest ? node.closest(PAGE) : node.parentElement
        return
      }
      if (node.classList.contains('sn-page')) {
        wrap = node
        layer = node.querySelector(LAYER)
        return
      }
      var nested = node.querySelector ? node.querySelector(LAYER) : null
      if (nested) {
        layer = nested
        wrap = (nested.closest && nested.closest(PAGE)) || nested.parentElement
        return
      }
      var parent = node.closest ? node.closest(PAGE) : null
      if (parent) {
        wrap = parent
        layer = parent.querySelector(LAYER)
      }
    }

    if (isElement(slot)) {
      adopt(slot)
    } else if (typeof slot === 'number' || (typeof slot === 'string' && /^\d+$/.test(slot))) {
      adopt(document.querySelector(PAGE + '[data-page="' + Number(slot) + '"]'))
    } else if (typeof slot === 'string') {
      try {
        adopt(document.querySelector(slot))
      } catch (_) {}
    } else if (slot && typeof slot === 'object') {
      var wraps = [slot.wrap, slot.pageEl, slot.page, slot.el, slot.element]
      for (var i = 0; i < wraps.length; i++) {
        if (isElement(wraps[i])) {
          adopt(wraps[i])
          break
        }
      }
      var layers = [slot.textLayer, slot.textlayer, slot.layer, slot.textEl]
      for (var j = 0; j < layers.length; j++) {
        if (isElement(layers[j])) {
          adopt(layers[j])
          break
        }
      }
      if ((!isElement(wrap) || !isElement(layer)) && (slot.num != null || slot.pageNumber != null)) {
        var num = slot.num != null ? slot.num : slot.pageNumber
        adopt(document.querySelector(PAGE + '[data-page="' + Number(num) + '"]'))
      }
    }

    if (!isElement(wrap) && isElement(layer)) {
      wrap = (layer.closest && layer.closest(PAGE)) || layer.parentElement
    }
    if (!isElement(wrap) || !isElement(layer)) return null
    return { wrap: wrap, layer: layer }
  }

  function rangeRect(doc, node, start, end) {
    var range = doc.createRange()
    range.setStart(node, start)
    range.setEnd(node, end)

    var clientRects = null
    try {
      clientRects = range.getClientRects()
    } catch (_) {}

    var best = null
    if (clientRects) {
      for (var i = 0; i < clientRects.length; i++) {
        var rect = clientRects[i]
        if (!rect || rect.width < 0.5 || rect.height < 0.5) continue
        if (!best || rect.width * rect.height > best.width * best.height) best = rect
      }
    }
    if (!best) {
      var bounds = range.getBoundingClientRect()
      if (bounds && bounds.width >= 0.5 && bounds.height >= 0.5) best = bounds
    }
    if (!best) return null
    return {
      left: best.left,
      top: best.top,
      right: best.right,
      bottom: best.bottom,
      width: best.width,
      height: best.height
    }
  }

  function shouldGlue(previous, next) {
    if (previous.node === next.node) return false
    var height = Math.min(previous.height, next.height)
    if (height <= 0) return false

    var overlap = Math.min(previous.bottom, next.bottom) - Math.max(previous.top, next.top)
    if (overlap < height * 0.35) return false

    var gap = next.left - previous.right
    if (gap < -height * 1.5) return false
    if (previous.text === next.text && Math.abs(gap) < 1) return false

    if (gap <= Math.max(1, height * 0.18)) return true
    if (CLOSE_PUNCT.test(next.text) && gap <= Math.max(2, height * 0.35)) return true
    return false
  }

  function collectWords(layer) {
    var doc = layer.ownerDocument || document
    var walker = doc.createTreeWalker(layer, 4, null)
    var tokens = []
    var node

    while ((node = walker.nextNode())) {
      var value = node.nodeValue
      if (!value || !/\S/.test(value)) continue
      var parent = node.parentElement
      if (parent && parent.closest && parent.closest('script,style,noscript,template,textarea,svg')) continue

      var pattern = /\S+/g
      var match
      while ((match = pattern.exec(value))) {
        var rect = rangeRect(doc, node, match.index, match.index + match[0].length)
        if (!rect) continue
        tokens.push({
          text: match[0],
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
          node: node,
          start: match.index,
          end: match.index + match[0].length
        })
      }
    }

    var words = []
    for (var i = 0; i < tokens.length; i++) {
      var token = tokens[i]
      var previous = words[words.length - 1]
      if (previous && shouldGlue(previous, token)) {
        previous.text += token.text
        previous.left = Math.min(previous.left, token.left)
        previous.top = Math.min(previous.top, token.top)
        previous.right = Math.max(previous.right, token.right)
        previous.bottom = Math.max(previous.bottom, token.bottom)
        previous.width = previous.right - previous.left
        previous.height = previous.bottom - previous.top
        previous.node = token.node
        previous.start = token.start
        previous.end = token.end
      } else {
        words.push(token)
      }
    }
    return words
  }

  function groupLines(words) {
    var sorted = words.slice().sort(function (a, b) {
      return a.top - b.top || a.left - b.left
    })
    var lines = []

    for (var i = 0; i < sorted.length; i++) {
      var word = sorted[i]
      var center = (word.top + word.bottom) / 2
      var target = null
      var best = Infinity

      for (var j = 0; j < lines.length; j++) {
        var line = lines[j]
        var minHeight = Math.min(line.height, word.height)
        var maxHeight = Math.max(line.height, word.height)
        var overlap = Math.min(line.bottom, word.bottom) - Math.max(line.top, word.top)
        var centerDiff = Math.abs(line.center - center)
        var same = (minHeight > 0 && overlap >= minHeight * 0.5) || centerDiff <= maxHeight * 0.55
        if (!same) continue
        var score = (overlap >= minHeight * 0.5 ? 0 : 1000) + centerDiff
        if (score < best) {
          best = score
          target = line
        }
      }

      if (target) {
        target.words.push(word)
        target.top = Math.min(target.top, word.top)
        target.bottom = Math.max(target.bottom, word.bottom)
        target.center = (target.top + target.bottom) / 2
        target.height = Math.max(target.height, word.height)
      } else {
        lines.push({
          words: [word],
          top: word.top,
          bottom: word.bottom,
          center: center,
          height: word.height
        })
      }
    }

    for (var k = 0; k < lines.length; k++) {
      var current = lines[k]
      current.words.sort(function (a, b) { return a.left - b.left })
      current.height = Math.max(1, median(current.words.map(function (w) { return w.height })))
      current.top = median(current.words.map(function (w) { return w.top }))
      current.bottom = Math.max(
        current.top + 1,
        median(current.words.map(function (w) { return w.bottom }))
      )
      current.center = (current.top + current.bottom) / 2
    }
    lines.sort(function (a, b) { return a.top - b.top })
    return lines
  }

  function verticalDistance(y, line) {
    var height = Math.max(1, line.height)
    var top = line.top + height * 0.3
    var bottom = line.bottom
    if (y < top) return { distance: top - y, side: 'above' }
    if (y > bottom) return { distance: y - bottom, side: 'below' }
    return { distance: 0, side: 'inside' }
  }

  function toleranceFor(line, side) {
    var height = Math.max(4, line.height)
    if (side === 'below') return Math.min(30, Math.max(6, height * 0.95))
    if (side === 'above') return Math.min(18, Math.max(4, height * 0.6))
    return 0
  }

  function nearestWordGap(line, left, right) {
    var best = Infinity
    for (var i = 0; i < line.words.length; i++) {
      var word = line.words[i]
      var gap = 0
      if (word.right < left) gap = left - word.right
      else if (word.left > right) gap = word.left - right
      if (gap < best) best = gap
    }
    return best
  }

  function lineScore(line, start, end, left, right) {
    var fromStart = verticalDistance(start.y, line)
    var fromEnd = verticalDistance(end.y, line)
    var startTolerance = toleranceFor(line, fromStart.side)
    var endTolerance = toleranceFor(line, fromEnd.side)
    var startOut = fromStart.distance > startTolerance
    var endOut = fromEnd.distance > endTolerance

    // Un extremo puede desviarse algo si el otro sigue pegado a la línea.
    if (startOut && endOut) return null
    if (startOut && fromStart.distance > startTolerance * 1.35) return null
    if (endOut && fromEnd.distance > endTolerance * 1.35) return null

    var horizontalGap = nearestWordGap(line, left, right)
    if (!isFinite(horizontalGap) || horizontalGap > Math.max(36, line.height * 2.4)) return null

    var startCost = fromStart.side === 'below' ? fromStart.distance * 0.78 : fromStart.distance
    var endCost = fromEnd.side === 'below' ? fromEnd.distance * 0.78 : fromEnd.distance
    var middleY = (start.y + end.y) / 2
    return startCost + endCost + horizontalGap * 0.12 + Math.abs(middleY - line.center) * 0.015
  }

  function pickLine(lines, start, end) {
    var left = Math.min(start.x, end.x)
    var right = Math.max(start.x, end.x)
    var chosen = null
    var best = Infinity

    for (var i = 0; i < lines.length; i++) {
      var score = lineScore(lines[i], start, end, left, right)
      if (score !== null && score < best) {
        best = score
        chosen = lines[i]
      }
    }
    return chosen
  }

  function pickWords(line, left, right) {
    var words = line.words
    var hits = []

    for (var i = 0; i < words.length; i++) {
      var word = words[i]
      if (word.right >= left - 0.5 && word.left <= right + 0.5) hits.push(i)
    }
    if (hits.length) return words.slice(hits[0], hits[hits.length - 1] + 1)

    var minimum = Infinity
    var gaps = words.map(function (word) {
      var gap = 0
      if (word.right < left) gap = left - word.right
      else if (word.left > right) gap = word.left - right
      if (gap < minimum) minimum = gap
      return gap
    })

    var slack = Math.max(1.5, line.height * 0.25)
    var picked = []
    for (var j = 0; j < words.length; j++) {
      if (gaps[j] <= minimum + slack) picked.push(words[j])
    }
    return picked
  }

  function joinWords(words) {
    var output = ''
    var previous = null

    for (var i = 0; i < words.length; i++) {
      var word = words[i]
      var text = String(word.text || '')
        .replace(/[\u200b-\u200d\ufeff]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
      if (!text) continue

      if (previous) {
        var gap = word.left - previous.right
        var height = Math.min(word.height, previous.height)
        var cjk = CJK.test(text.charAt(0)) || CJK.test(previous.text.slice(-1))
        var closes = CLOSE_PUNCT.test(text)
        var opens = OPEN_PUNCT.test(previous.text)
        if (!cjk && !closes && !opens && gap > -height * 0.5) output += ' '
      }
      output += text
      previous = word
    }
    return output.trim()
  }

  function normalizeRect(left, top, right, bottom, pageRect) {
    var width = right - left
    var height = bottom - top
    if (width < 2 || height < 2) return null

    var px = left - pageRect.left
    var py = top - pageRect.top
    if (px + width < 0 || py + height < 0 || px > pageRect.width || py > pageRect.height) return null

    var x = px / pageRect.width
    var y = py / pageRect.height
    var w = width / pageRect.width
    var h = height / pageRect.height

    x = Math.max(0, Math.min(1, x))
    y = Math.max(0, Math.min(1, y))
    w = Math.max(0, Math.min(1 - x, w))
    h = Math.max(0, Math.min(1 - y, h))
    if (w * pageRect.width < 2 || h * pageRect.height < 2) return null

    return [round4(x), round4(y), round4(w), round4(h)]
  }

  window.snapUnderline = function (slot, start, end) {
    try {
      var target = resolveSlot(slot)
      if (!target) return null

      var from = readPoint(start)
      var to = readPoint(end)
      if (!from || !to) return null

      var pageRect = target.wrap.getBoundingClientRect()
      if (!pageRect || pageRect.width < 2 || pageRect.height < 2) return null

      var words = collectWords(target.layer)
      if (!words.length) return null

      var lines = groupLines(words)
      var line = pickLine(lines, from, to)
      if (!line) return null

      var left = Math.min(from.x, to.x)
      var right = Math.max(from.x, to.x)
      var picked = pickWords(line, left, right)
      if (!picked.length) return null

      var text = joinWords(picked)
      if (!text) return null

      var firstLeft = Infinity
      var lastRight = -Infinity
      var top = Infinity
      var bottom = -Infinity
      for (var i = 0; i < picked.length; i++) {
        if (picked[i].left < firstLeft) firstLeft = picked[i].left
        if (picked[i].right > lastRight) lastRight = picked[i].right
        if (picked[i].top < top) top = picked[i].top
        if (picked[i].bottom > bottom) bottom = picked[i].bottom
      }

      var rect = normalizeRect(firstLeft, top, lastRight, bottom, pageRect)
      if (!rect) return null
      return { rects: [rect], text: text }
    } catch (_) {
      return null
    }
  }
})()
