/* follow.js - classic script, no dependencies.
 *
 * window.readingMap(content) -> { text, offset(range, layer), rects(start, end, layer) }
 *   content : PDF.js getTextContent() result for one page.
 *   text    : exactly the normalized string voice.js reads for that page.
 *   offset  : index in text for the start of a DOM Range, snapped to the
 *             start of the word at that point (nearest preceding word when
 *             the range starts on whitespace/punctuation). null when the
 *             range does not start inside the given .sn-text-layer.
 *   rects   : DOMRect[] in client coordinates covering text[start, end) on
 *             the visible PDF.js spans, with fragments merged per line.
 *             Private Ranges only; the document selection is never read or
 *             modified.
 *
 * layer accepts the .sn-text-layer element, its .sn-page wrapper, a selector,
 * or a notes.js slot ({ wrap, textLayer, num }). The page index is built once
 * per layer and reused until that layer is re-rendered.
 */
(function () {
  'use strict'

  var LAYER = '.sn-text-layer'
  var PAGE = '.sn-page'
  var SKIP = 'script,style,noscript,template,textarea,svg'
  var SPACE = /\s/
  var WORD = /[\p{L}\p{N}\p{M}_]/u
  var HYPHEN = /(\p{L})-\s+(\p{Ll})/gu

  function isElement(value) {
    return !!value && value.nodeType === 1
  }

  function clamp(value, min, max) {
    return value < min ? min : value > max ? max : value
  }

  function squash(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim()
  }

  function resolveLayer(layer) {
    var node = layer

    if (typeof node === 'string') {
      try {
        node = document.querySelector(node)
      } catch (_) {
        return null
      }
    }

    if (isElement(node)) {
      if (node.matches('.sn-text-layer, .sn-translated-copy')) return node
      var nested = node.querySelector ? node.querySelector(LAYER) : null
      if (nested) return nested
      return null
    }

    if (node && typeof node === 'object') {
      var layers = [node.textLayer, node.textlayer, node.layer, node.textEl]
      for (var i = 0; i < layers.length; i++) {
        if (isElement(layers[i])) return resolveLayer(layers[i])
      }
      var wraps = [node.wrap, node.pageEl, node.page, node.el, node.element]
      for (var j = 0; j < wraps.length; j++) {
        if (isElement(wraps[j])) return resolveLayer(wraps[j])
      }
      if (node.num != null || node.pageNumber != null) {
        var num = node.num != null ? node.num : node.pageNumber
        return resolveLayer(document.querySelector(PAGE + '[data-page="' + Number(num) + '"]'))
      }
    }

    return null
  }

  function copyRange(sourceText, sourceItems, sourcePositions, from, to, output) {
    output.text += sourceText.slice(from, to)
    for (var i = from; i < to; i++) {
      output.items.push(sourceItems[i])
      output.positions.push(sourcePositions[i])
    }
  }

  function build(rawText, rawItems, rawPositions, count, itemStrings) {
    // voice.js: .replace(/(\p{L})-\s+(\p{Ll})/gu, '$1$2')
    var stage = { text: '', items: [], positions: [] }
    var hyphen = new RegExp(HYPHEN.source, 'gu')
    var last = 0
    var match

    while ((match = hyphen.exec(rawText))) {
      copyRange(rawText, rawItems, rawPositions, last, match.index, stage)
      copyRange(
        rawText,
        rawItems,
        rawPositions,
        match.index,
        match.index + match[1].length,
        stage
      )
      var lower = match.index + match[0].length - match[2].length
      copyRange(
        rawText,
        rawItems,
        rawPositions,
        lower,
        lower + match[2].length,
        stage
      )
      last = match.index + match[0].length
    }
    copyRange(rawText, rawItems, rawPositions, last, rawText.length, stage)

    // voice.js: .replace(/\s+/g, ' ').trim()
    var text = ''
    var charItem = []
    var charPos = []
    var inSpace = false

    for (var i = 0; i < stage.text.length; i++) {
      var ch = stage.text.charAt(i)
      if (SPACE.test(ch)) {
        if (inSpace) continue
        text += ' '
        charItem.push(stage.items[i])
        charPos.push(stage.positions[i])
        inSpace = true
      } else {
        text += ch
        charItem.push(stage.items[i])
        charPos.push(stage.positions[i])
        inSpace = false
      }
    }

    var from = 0
    var to = text.length
    while (from < to && text.charCodeAt(from) === 32) from++
    while (to > from && text.charCodeAt(to - 1) === 32) to--
    if (from > 0 || to < text.length) {
      text = text.slice(from, to)
      charItem = charItem.slice(from, to)
      charPos = charPos.slice(from, to)
    }

    var items = new Int32Array(charItem)
    var positions = new Int32Array(charPos)
    var base = new Int32Array(count)
    var sizes = new Int32Array(count)
    base.fill(-1)

    for (var k = 0; k < items.length; k++) {
      var item = items[k]
      if (item < 0 || item >= count) continue
      if (base[item] < 0) base[item] = k
      sizes[item]++
    }

    return {
      text: text,
      itemStrings: itemStrings,
      items: items,
      positions: positions,
      base: base,
      sizes: sizes
    }
  }

  function firstText(node) {
    if (node.nodeType === 3) return node
    var child = node.firstChild
    while (child) {
      var found = firstText(child)
      if (found) return found
      child = child.nextSibling
    }
    return null
  }

  function lastText(node) {
    if (node.nodeType === 3) return node
    var child = node.lastChild
    while (child) {
      var found = lastText(child)
      if (found) return found
      child = child.previousSibling
    }
    return null
  }

  function boundaryPoint(node, offset) {
    var children = node.childNodes
    if (!children || !children.length) return null
    var index = clamp(offset | 0, 0, children.length)

    for (var i = index; i < children.length; i++) {
      var after = firstText(children[i])
      if (after) return { node: after, offset: 0 }
    }
    for (var j = index - 1; j >= 0; j--) {
      var before = lastText(children[j])
      if (before) return { node: before, offset: (before.nodeValue || '').length }
    }
    return null
  }

  function pickRange(value) {
    if (!value) return null
    if (value.startContainer) return value
    if (typeof value.getRangeAt === 'function' && value.rangeCount) {
      try {
        return value.getRangeAt(0)
      } catch (_) {}
    }
    return null
  }

  function startPoint(range, layer) {
    if (!range) return null
    var node = range.startContainer
    var offset = range.startOffset
    if (!node) return null

    if (node.nodeType === 3) {
      if (node !== layer && !layer.contains(node)) return null
      return { node: node, offset: clamp(offset | 0, 0, (node.nodeValue || '').length) }
    }

    if (node.nodeType === 1 || node.nodeType === 9 || node.nodeType === 11) {
      if (node !== layer && !layer.contains(node)) return null
      var point = boundaryPoint(node, offset)
      if (!point) return null
      if (point.node !== layer && !layer.contains(point.node)) return null
      return point
    }

    return null
  }

  function collectTextNodes(layer) {
    var doc = layer.ownerDocument || document
    var nodes = []
    var walker

    try {
      walker = doc.createTreeWalker(
        layer,
        4,
        function (node) {
          var parent = node.parentNode
          if (!parent || parent.nodeType !== 1) return 2
          var tag = parent.localName || parent.tagName || ''
          if (String(tag).toLowerCase() !== 'span') return 2
          if (parent.closest && parent.closest(SKIP)) return 2
          return 1
        },
        false
      )
    } catch (_) {
      return nodes
    }

    var node
    while ((node = walker.nextNode())) nodes.push(node)
    return nodes
  }

  function makeEntry(node, item, start, length) {
    start = Math.max(0, start | 0)
    return {
      node: node,
      item: item,
      start: start,
      end: start + (length | 0)
    }
  }

  function buildLayerIndex(layer, map) {
    var nodes = collectTextNodes(layer)
    var entries = new Array(nodes.length)
    var renderable = []
    var i

    for (i = 0; i < map.itemStrings.length; i++) {
      if (map.itemStrings[i] !== '') renderable.push(i)
    }

    var direct = nodes.length === renderable.length
    if (direct) {
      for (i = 0; i < nodes.length; i++) {
        if ((nodes[i].nodeValue || '') !== map.itemStrings[renderable[i]]) {
          direct = false
          break
        }
      }
    }

    if (direct) {
      for (i = 0; i < nodes.length; i++) {
        entries[i] = makeEntry(nodes[i], renderable[i], 0, (nodes[i].nodeValue || '').length)
      }
    } else {
      // A changed DOM sequence (extra/missing spans). Match text values in
      // order so blank spans, duplicated runs and virtual spaces still line up.
      var cursor = 0
      var previous = null
      for (i = 0; i < nodes.length; i++) {
        var value = nodes[i].nodeValue || ''
        var found = -1
        var foundAt = -1
        var foundStart = 0
        var k

        for (k = cursor; k < renderable.length; k++) {
          if (map.itemStrings[renderable[k]] === value) {
            found = renderable[k]
            foundAt = k
            break
          }
        }
        if (found < 0) {
          var flat = squash(value)
          for (k = cursor; k < renderable.length; k++) {
            if (squash(map.itemStrings[renderable[k]]) === flat) {
              found = renderable[k]
              foundAt = k
              break
            }
          }
        }
        if (found < 0 && value.length > 1) {
          for (k = cursor; k < renderable.length; k++) {
            var at = map.itemStrings[renderable[k]].indexOf(value)
            if (at >= 0) {
              found = renderable[k]
              foundAt = k
              foundStart = at
              break
            }
          }
        }

        // A duplicate/split span of the item already matched (fake bold,
        // renderer splitting one item into several nodes).
        if (found < 0 && previous && value) {
          var whole = map.itemStrings[previous.item]
          var offset = whole.indexOf(value, Math.min(previous.end, whole.length))
          if (offset < 0) offset = whole.indexOf(value)
          if (offset >= 0) {
            found = previous.item
            foundStart = offset
          }
        }

        // A duplicate left behind by the renderer with no forward partner.
        if (found < 0 && value && /\S/.test(value)) {
          for (k = renderable.length - 1; k >= 0; k--) {
            if (map.itemStrings[renderable[k]] === value) {
              found = renderable[k]
              break
            }
          }
        }

        if (found >= 0) {
          entries[i] = makeEntry(nodes[i], found, foundStart, value.length)
          if (foundAt >= 0) cursor = foundAt + 1
          previous = entries[i]
        } else {
          entries[i] = null
        }
      }
    }

    var byNode = new Map()
    var itemNodes = new Array(map.itemStrings.length)

    for (i = 0; i < entries.length; i++) {
      var entry = entries[i]
      if (entry) {
        byNode.set(entry.node, entry)
        if (!itemNodes[entry.item]) itemNodes[entry.item] = []
        itemNodes[entry.item].push(entry)
        continue
      }

      // A whitespace-only span that is not backed by a text item (a virtual
      // space added by the renderer). Keep it clickable for offset(); it
      // contributes no rects because no normalized character points to it.
      var empty = nodes[i].nodeValue || ''
      if (!empty || /\S/.test(empty)) continue
      var before = null
      var after = null
      var j

      for (j = i - 1; j >= 0; j--) {
        if (entries[j]) {
          before = entries[j]
          break
        }
      }
      for (j = i + 1; j < entries.length; j++) {
        if (entries[j]) {
          after = entries[j]
          break
        }
      }

      if (before) {
        byNode.set(nodes[i], {
          node: nodes[i],
          item: before.item,
          start: before.end,
          end: before.end
        })
      } else if (after) {
        byNode.set(nodes[i], {
          node: nodes[i],
          item: after.item,
          start: after.start,
          end: after.start
        })
      }
    }

    return {
      layer: layer,
      nodes: nodes,
      entries: entries,
      byNode: byNode,
      itemNodes: itemNodes
    }
  }

  function charAt(text, index) {
    var code = text.codePointAt(index)
    return code === undefined ? '' : String.fromCodePoint(code)
  }

  function isWordAt(text, index) {
    if (index < 0 || index >= text.length) return false
    return WORD.test(charAt(text, index))
  }

  function previousIndex(text, index) {
    if (index <= 0) return -1
    var low = text.charCodeAt(index - 1)
    if (low >= 0xdc00 && low <= 0xdfff && index >= 2) {
      var high = text.charCodeAt(index - 2)
      if (high >= 0xd800 && high <= 0xdbff) return index - 2
    }
    return index - 1
  }

  function nextIndex(text, index) {
    if (index >= text.length) return text.length
    var high = text.charCodeAt(index)
    if (high >= 0xd800 && high <= 0xdbff && index + 1 < text.length) {
      var low = text.charCodeAt(index + 1)
      if (low >= 0xdc00 && low <= 0xdfff) return index + 2
    }
    return index + 1
  }

  function indexAtPosition(map, item, position) {
    var base = map.base[item]
    if (base >= 0) {
      var low = base
      var high = base + map.sizes[item]
      while (low < high) {
        var middle = (low + high) >> 1
        if (map.positions[middle] < position) low = middle + 1
        else high = middle
      }
      return low
    }

    for (var i = item + 1; i < map.base.length; i++) {
      if (map.base[i] >= 0) return map.base[i]
    }
    for (var j = item - 1; j >= 0; j--) {
      if (map.base[j] >= 0) return map.base[j] + map.sizes[j]
    }
    return 0
  }

  function wordStart(text, index) {
    var length = text.length
    if (!length) return 0
    var start = clamp(index | 0, 0, length)
    var probe

    if (start < length && isWordAt(text, start)) {
      probe = start
    } else {
      probe = start < length ? previousIndex(text, start) : previousIndex(text, length)
      while (probe >= 0 && !isWordAt(text, probe)) probe = previousIndex(text, probe)
    }

    if (probe < 0) {
      probe = start
      while (probe < length && !isWordAt(text, probe)) probe = nextIndex(text, probe)
      if (probe >= length) return start
    }

    while (true) {
      var previous = previousIndex(text, probe)
      if (previous < 0 || !isWordAt(text, previous)) break
      probe = previous
    }
    return probe
  }

  function locate(entries, position, isEnd) {
    if (!entries || !entries.length) return null
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i]
      var length = entry.end - entry.start
      if (position < entry.end) {
        return { node: entry.node, offset: clamp(position - entry.start, 0, length) }
      }
      if (position === entry.end) {
        if (!isEnd && i + 1 < entries.length && entries[i + 1].start === position) continue
        return { node: entry.node, offset: length }
      }
    }
    var last = entries[entries.length - 1]
    return { node: last.node, offset: last.end - last.start }
  }

  function makeRect(win, rect) {
    if (win && typeof win.DOMRect === 'function') {
      try {
        return new win.DOMRect(rect.left, rect.top, rect.width, rect.height)
      } catch (_) {}
    }
    return rect
  }

  function mergeClientRects(input, win) {
    if (!input || input.length < 2) return input

    var sorted = input.slice().sort(function (a, b) {
      return a.top - b.top || a.left - b.left
    })
    var merged = []

    for (var i = 0; i < sorted.length; i++) {
      var rect = sorted[i]
      var left = rect.left
      var top = rect.top
      var right = rect.left + rect.width
      var bottom = rect.top + rect.height
      var target = null

      for (var j = merged.length - 1; j >= 0; j--) {
        var line = merged[j]
        var height = Math.min(line.bottom - line.top, rect.height)
        if (height <= 0) continue
        var overlap = Math.min(line.bottom, bottom) - Math.max(line.top, top)
        if (overlap < height * 0.5) continue
        var gap = Math.max(line.left, left) - Math.min(line.right, right)
        if (gap <= Math.max(2, rect.height)) {
          target = line
          break
        }
      }

      if (target) {
        target.left = Math.min(target.left, left)
        target.top = Math.min(target.top, top)
        target.right = Math.max(target.right, right)
        target.bottom = Math.max(target.bottom, bottom)
        target.width = target.right - target.left
        target.height = target.bottom - target.top
      } else {
        merged.push({
          left: left,
          top: top,
          right: right,
          bottom: bottom,
          width: right - left,
          height: bottom - top
        })
      }
    }

    return merged.map(function (rect) {
      return makeRect(win, rect)
    })
  }

  window.readingMap = function (content) {
    var items = content && content.items && typeof content.items.length === 'number'
      ? content.items
      : []
    var count = items.length
    var strings = new Array(count)
    var total = 0
    var i

    for (i = 0; i < count; i++) {
      var value = items[i] && items[i].str
      strings[i] = value == null ? '' : String(value)
      total += strings[i].length
    }

    var rawLength = total + (count > 1 ? count - 1 : 0)
    var rawItems = new Int32Array(rawLength)
    var rawPositions = new Int32Array(rawLength)
    var at = 0

    for (i = 0; i < count; i++) {
      if (i) {
        rawItems[at] = i - 1
        rawPositions[at] = strings[i - 1].length
        at++
      }
      var string = strings[i]
      for (var p = 0; p < string.length; p++) {
        rawItems[at] = i
        rawPositions[at] = p
        at++
      }
    }

    var map = build(strings.join(' '), rawItems, rawPositions, count, strings)
    var caches = new WeakMap()

    function layerIndex(layer) {
      var cached = caches.get(layer)
      if (cached && cached.nodes.length && layer.contains(cached.nodes[0])) return cached
      var made = buildLayerIndex(layer, map)
      if (made.nodes.length) caches.set(layer, made)
      return made
    }

    function offset(range, layer) {
      try {
        if (!map.text.length) return null
        var target = resolveLayer(layer)
        if (!target) return null
        var point = startPoint(pickRange(range), target)
        if (!point) return null

        var index = layerIndex(target)
        var entry = index.byNode.get(point.node)
        if (!entry) return null

        var position = entry.start + point.offset
        var textIndex = indexAtPosition(map, entry.item, position)
        return wordStart(map.text, textIndex)
      } catch (_) {
        return null
      }
    }

    function rects(start, end, layer) {
      try {
        var target = resolveLayer(layer)
        if (!target) return []

        start = Math.floor(Number(start))
        end = Math.ceil(Number(end))
        if (!isFinite(start) || !isFinite(end)) return []

        start = clamp(start, 0, map.text.length)
        end = clamp(end, 0, map.text.length)
        if (end <= start) return []

        var index = layerIndex(target)
        if (!index.nodes.length) return []

        var doc = target.ownerDocument || document
        var win = doc.defaultView || window
        var output = []
        var seen = new Set()

        for (var k = start; k < end;) {
          var item = map.items[k]
          var next = k + 1
          while (next < end && map.items[next] === item) next++

          var from = map.positions[k]
          var to = map.positions[next - 1] + 1
          if (to > from) {
            var entries = index.itemNodes[item]
            if (entries && entries.length) {
              var beginPoint = locate(entries, from, false)
              var endPoint = locate(entries, to, true)
              if (beginPoint && endPoint) {
                try {
                  var range = doc.createRange()
                  range.setStart(beginPoint.node, beginPoint.offset)
                  range.setEnd(endPoint.node, endPoint.offset)

                  var found = range.getClientRects()
                  if (!found || !found.length) {
                    var box = range.getBoundingClientRect()
                    if (box && box.width >= 0.5 && box.height >= 0.5) found = [box]
                  }

                  for (var r = 0; found && r < found.length; r++) {
                    var rect = found[r]
                    if (!rect || !(rect.width > 0.25) || !(rect.height > 0.25)) continue
                    var key = Math.round(rect.left * 100) + '|' + Math.round(rect.top * 100) + '|' +
                      Math.round(rect.width * 100) + '|' + Math.round(rect.height * 100)
                    if (seen.has(key)) continue
                    seen.add(key)
                    output.push(makeRect(win, rect))
                  }
                } catch (_) {}
              }
            }
          }
          k = next
        }

        return mergeClientRects(output, win)
      } catch (_) {
        return []
      }
    }

    return { text: map.text, offset: offset, rects: rects }
  }
})()
