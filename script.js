/* Карта в рамке: масштаб, перемещение с ограничением по краям, точки, блок с описанием, режим редактора. */
(function () {
  'use strict';

  var MAP_W = 8000;        /* размер картинки карты по ширине */
  var MAP_H = 4300;        /* размер картинки карты по высоте */
  var ZOOM_FACTOR = 5;     /* во сколько раз можно приблизить относительно исходного вида */

  var $ = function (id) { return document.getElementById(id); };

  var frame = $('frame'), stage = $('stage'), mapImg = $('map'), card = $('card');
  if (!frame || !stage) return;          /* страница старой версии — молча выходим */

  var EDIT = new URLSearchParams(location.search).get('edit') === '1';
  var POINTS = [];
  var current = null;
  var dirty = false;
  var dragged = false;

  var scale = 1, minScale = 0.1, maxScale = 1, tx = 0, ty = 0;

  /* ---------- Заглушка, если картинки нет ---------- */
  function noMap() { stage.classList.add('no-map'); }
  if (mapImg) {
    mapImg.addEventListener('error', noMap);
    if (mapImg.complete && mapImg.naturalWidth === 0) noMap();
  }

  /* ---------- Масштаб и границы ---------- */
  function measure() {
    var fw = frame.clientWidth, fh = frame.clientHeight;
    minScale = Math.max(fw / MAP_W, fh / MAP_H);   /* карта всегда закрывает рамку целиком */
    maxScale = minScale * ZOOM_FACTOR;
    return { fw: fw, fh: fh };
  }

  function apply() {
    var l = measure();

    if (scale < minScale) scale = minScale;
    if (scale > maxScale) scale = maxScale;

    /* край рамки не выходит за край карты */
    tx = Math.min(0, Math.max(l.fw - MAP_W * scale, tx));
    ty = Math.min(0, Math.max(l.fh - MAP_H * scale, ty));

    stage.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + scale + ')';
    stage.style.setProperty('--inv', 1 / scale);
  }

  function zoomAt(cx, cy, newScale) {
    measure();
    newScale = Math.min(maxScale, Math.max(minScale, newScale));
    var mx = (cx - tx) / scale;
    var my = (cy - ty) / scale;
    scale = newScale;
    tx = cx - mx * scale;
    ty = cy - my * scale;
    apply();
  }

  function frameCenter() {
    return { x: frame.clientWidth / 2, y: frame.clientHeight / 2 };
  }

  function resetView() {
    measure();
    scale = minScale;
    tx = (frame.clientWidth - MAP_W * scale) / 2;
    ty = (frame.clientHeight - MAP_H * scale) / 2;
    apply();
  }

  /* Исходный вид ставим сразу, до всего остального */
  resetView();

  window.addEventListener('resize', function () {
    var wasMin = Math.abs(scale - minScale) < 0.0001;
    if (wasMin) resetView(); else apply();
  });

  /* ---------- Колёсико мыши ---------- */
  frame.addEventListener('wheel', function (e) {
    e.preventDefault();
    var r = frame.getBoundingClientRect();
    zoomAt(e.clientX - r.left, e.clientY - r.top, scale * Math.exp(-e.deltaY * 0.0015));
  }, { passive: false });

  /* ---------- Кнопки масштаба ---------- */
  function on(id, fn) {
    var el = $(id);
    if (el) el.addEventListener('click', fn);
  }
  on('zoom-in', function () { var c = frameCenter(); zoomAt(c.x, c.y, scale * 1.4); });
  on('zoom-out', function () { var c = frameCenter(); zoomAt(c.x, c.y, scale / 1.4); });
  on('zoom-reset', resetView);

  /* ---------- Перетаскивание и щипок ---------- */
  var pointers = {};
  var startPos = null;
  var lastDist = 0;

  function count() { return Object.keys(pointers).length; }

  function two() {
    var ids = Object.keys(pointers);
    var a = pointers[ids[0]], b = pointers[ids[1]];
    return {
      cx: (a.x + b.x) / 2,
      cy: (a.y + b.y) / 2,
      d: Math.hypot(a.x - b.x, a.y - b.y)
    };
  }

  frame.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target.closest('.zoom-ctl')) return;
    if (EDIT && e.target.closest('.point')) return;

    if (count() === 0) dragged = false;
    pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
    if (count() === 1) startPos = { x: e.clientX, y: e.clientY };
    if (count() === 2) { dragged = true; lastDist = two().d; }
  });

  window.addEventListener('pointermove', function (e) {
    var p = pointers[e.pointerId];
    if (!p) return;

    if (count() === 2) {
      var before = two();
      p.x = e.clientX;
      p.y = e.clientY;
      var now = two();
      var r = frame.getBoundingClientRect();
      tx += now.cx - before.cx;
      ty += now.cy - before.cy;
      if (lastDist > 0) zoomAt(now.cx - r.left, now.cy - r.top, scale * now.d / lastDist);
      else apply();
      lastDist = now.d;
      return;
    }

    if (!dragged) {
      if (!startPos) return;
      if (Math.hypot(e.clientX - startPos.x, e.clientY - startPos.y) < 5) return;
      dragged = true;
      frame.classList.add('grabbing');
    }

    tx += e.clientX - p.x;
    ty += e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    apply();
  });

  function release(e) {
    delete pointers[e.pointerId];
    if (count() === 0) frame.classList.remove('grabbing');
    if (count() === 1) {
      var id = Object.keys(pointers)[0];
      startPos = { x: pointers[id].x, y: pointers[id].y };
      dragged = true;   /* после щипка не считаем это кликом */
    }
  }
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);

  /* ---------- Точки ---------- */
  function render() {
    var old = stage.querySelectorAll('.point');
    for (var i = 0; i < old.length; i++) old[i].remove();

    POINTS.forEach(function (p) {
      var el = document.createElement('button');
      el.type = 'button';
      el.className = 'point' + (p === current ? ' active' : '');
      el.style.left = p.x + '%';
      el.style.top = p.y + '%';
      el.title = p.title || 'Точка';
      el.setAttribute('aria-label', p.title || 'Точка');

      el.addEventListener('click', function (e) {
        e.stopPropagation();
        if (dragged || el.dataset.moved) { delete el.dataset.moved; return; }
        openCard(p);
      });

      if (EDIT) enablePointDrag(el, p);
      stage.appendChild(el);
    });
  }

  function toPercent(e) {
    var r = stage.getBoundingClientRect();   /* учитывает масштаб и сдвиг */
    return {
      x: +Math.min(100, Math.max(0, (e.clientX - r.left) / r.width * 100)).toFixed(2),
      y: +Math.min(100, Math.max(0, (e.clientY - r.top) / r.height * 100)).toFixed(2)
    };
  }

  /* ---------- Блок с описанием ---------- */
  function openCard(p) {
    current = p;
    if (!card) return;
    card.hidden = false;
    var view = $('view'), form = $('form');
    if (view) view.hidden = EDIT;
    if (form) form.hidden = !EDIT;

    if (EDIT) {
      if ($('f-title')) $('f-title').value = p.title || '';
      if ($('f-text')) $('f-text').value = p.text || '';
      if ($('f-image')) $('f-image').value = p.image || '';
      if ($('f-file')) $('f-file').value = '';
    } else {
      if ($('view-title')) $('view-title').textContent = p.title || '';
      if ($('view-text')) $('view-text').textContent = p.text || '';
      var img = $('view-img');
      if (img) {
        img.hidden = !p.image;
        if (p.image) { img.src = p.image; img.alt = p.title || ''; }
      }
    }
    render();
  }

  function closeCard() {
    current = null;
    if (card) card.hidden = true;
    render();
  }

  on('card-close', closeCard);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeCard();
  });
  frame.addEventListener('click', function (e) {
    if (dragged || e.target.closest('.zoom-ctl') || e.target.closest('.point')) return;
    closeCard();
  });

  /* ---------- Перетаскивание точки в редакторе ---------- */
  function enablePointDrag(el, p) {
    var start = null;

    el.addEventListener('pointerdown', function (e) {
      e.stopPropagation();
      start = { x: e.clientX, y: e.clientY };
      if (el.setPointerCapture) el.setPointerCapture(e.pointerId);
    });

    el.addEventListener('pointermove', function (e) {
      if (!start) return;
      if (!el.dataset.moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4) return;
      el.dataset.moved = '1';
      var pos = toPercent(e);
      p.x = pos.x;
      p.y = pos.y;
      el.style.left = p.x + '%';
      el.style.top = p.y + '%';
      dirty = true;
    });

    function stop() { start = null; }
    el.addEventListener('pointerup', stop);
    el.addEventListener('pointercancel', stop);
  }

  /* ---------- Режим редактора ---------- */
  if (EDIT) {
    document.body.classList.add('edit');
    if ($('editbar')) $('editbar').hidden = false;

    frame.addEventListener('dblclick', function (e) {
      if (e.target.closest('.point') || e.target.closest('.zoom-ctl')) return;
      var pos = toPercent(e);
      var p = { x: pos.x, y: pos.y, title: 'Новая точка', text: '', image: '' };
      POINTS.push(p);
      dirty = true;
      openCard(p);
    });

    function bind(id, key) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('input', function (e) {
        if (!current) return;
        current[key] = e.target.value;
        dirty = true;
      });
    }
    bind('f-title', 'title');
    bind('f-text', 'text');
    bind('f-image', 'image');

    on('f-file', function () {});
    var fileInput = $('f-file');
    if (fileInput) {
      fileInput.addEventListener('change', function (e) {
        var file = e.target.files && e.target.files[0];
        if (!file || !current) return;
        current.image = 'images/' + file.name;
        if ($('f-image')) $('f-image').value = current.image;
        dirty = true;
      });
    }

    on('f-delete', function () {
      if (!current) return;
      if (!confirm('Удалить эту точку?')) return;
      var i = POINTS.indexOf(current);
      if (i > -1) POINTS.splice(i, 1);
      dirty = true;
      closeCard();
    });

    on('download', function () {
      var link = document.createElement('a');
      link.href = URL.createObjectURL(
        new Blob([JSON.stringify(POINTS, null, 2) + '\n'], { type: 'application/json' })
      );
      link.download = 'points.json';
      link.click();
      setTimeout(function () { URL.revokeObjectURL(link.href); }, 2000);
      dirty = false;
    });

    window.addEventListener('beforeunload', function (e) {
      if (dirty) { e.preventDefault(); e.returnValue = ''; }
    });
  }

  /* ---------- Загрузка точек ---------- */
  fetch('points.json?v=' + Date.now(), { cache: 'no-store' })
    .then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function (data) {
      POINTS = Array.isArray(data) ? data : [];
      render();
    })
    .catch(function (err) {
      if ($('loaderr')) $('loaderr').hidden = false;
      console.error('points.json:', err);
    });
})();
