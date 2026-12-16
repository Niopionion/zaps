/* Карта в рамке: масштаб, перемещение с ограничением по краям, точки, блок с описанием, режим редактора. */
(function () {
  'use strict';

  var EDIT = new URLSearchParams(location.search).get('edit') === '1';
  var $ = function (id) { return document.getElementById(id); };

  var MAP_W = 8000, MAP_H = 4300;   /* размер вашей картинки */
  var MAX_SCALE = 1.5;              /* предел приближения (1 = пиксель в пиксель) */

  var frame = $('frame'), stage = $('stage'), mapImg = $('map'), card = $('card');

  var POINTS = [];
  var current = null;
  var dirty = false;
  var dragged = false;

  var scale = 1, minScale = 0.1, tx = 0, ty = 0;

  /* ---------- Заглушка, если картинки нет ---------- */
  function noMap() { stage.classList.add('no-map'); }
  mapImg.addEventListener('error', noMap);
  if (mapImg.complete && mapImg.naturalWidth === 0) noMap();

  /* ---------- Масштаб и границы ---------- */
  function limits() {
    var fw = frame.clientWidth, fh = frame.clientHeight;
    minScale = Math.max(fw / MAP_W, fh / MAP_H);   /* карта всегда закрывает всю рамку */
    return { fw: fw, fh: fh };
  }

  function apply() {
    var l = limits();
    if (scale < minScale) scale = minScale;
    if (scale > Math.max(MAX_SCALE, minScale)) scale = Math.max(MAX_SCALE, minScale);
    /* край рамки не может уйти за край карты */
    tx = Math.min(0, Math.max(l.fw - MAP_W * scale, tx));
    ty = Math.min(0, Math.max(l.fh - MAP_H * scale, ty));
    stage.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + scale + ')';
    stage.style.setProperty('--inv', 1 / scale);
  }

  function zoomAt(cx, cy, newScale) {
    limits();
    newScale = Math.min(Math.max(MAX_SCALE, minScale), Math.max(minScale, newScale));
    var mx = (cx - tx) / scale, my = (cy - ty) / scale;
    scale = newScale;
    tx = cx - mx * scale;
    ty = cy - my * scale;
    apply();
  }

  function frameCenter() { return { x: frame.clientWidth / 2, y: frame.clientHeight / 2 }; }

  function resetView() {
    limits();
    scale = minScale;
    tx = (frame.clientWidth - MAP_W * scale) / 2;
    ty = 0;
    apply();
  }

  window.addEventListener('resize', apply);

  /* Колёсико мыши */
  frame.addEventListener('wheel', function (e) {
    e.preventDefault();
    var r = frame.getBoundingClientRect();
    zoomAt(e.clientX - r.left, e.clientY - r.top, scale * Math.exp(-e.deltaY * 0.0015));
  }, { passive: false });

  /* Кнопки */
  $('zoom-in').addEventListener('click', function () { var c = frameCenter(); zoomAt(c.x, c.y, scale * 1.4); });
  $('zoom-out').addEventListener('click', function () { var c = frameCenter(); zoomAt(c.x, c.y, scale / 1.4); });
  $('zoom-reset').addEventListener('click', resetView);

  /* ---------- Перемещение мышью и пальцем, щипок на телефоне ---------- */
  var pointers = {};   /* id -> {x, y} */
  var startPos = null, lastDist = 0;

  function count() { return Object.keys(pointers).length; }
  function two() {
    var ids = Object.keys(pointers), a = pointers[ids[0]], b = pointers[ids[1]];
    return {
      cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2,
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
      p.x = e.clientX; p.y = e.clientY;
      var now = two(), r = frame.getBoundingClientRect();
      tx += now.cx - before.cx;
      ty += now.cy - before.cy;
      if (lastDist > 0) zoomAt(now.cx - r.left, now.cy - r.top, scale * now.d / lastDist);
      else apply();
      lastDist = now.d;
      return;
    }

    if (!dragged) {
      if (Math.hypot(e.clientX - startPos.x, e.clientY - startPos.y) < 5) return;
      dragged = true;
      frame.classList.add('grabbing');
    }
    tx += e.clientX - p.x;
    ty += e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    apply();
  });

  function release(e) {
    delete pointers[e.pointerId];
    if (count() === 0) frame.classList.remove('grabbing');
    if (count() === 1) {   /* после щипка продолжаем двигать одним пальцем */
      var id = Object.keys(pointers)[0];
      startPos = { x: pointers[id].x, y: pointers[id].y };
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
    var r = stage.getBoundingClientRect();   /* учитывает текущий масштаб и сдвиг */
    return {
      x: +Math.min(100, Math.max(0, (e.clientX - r.left) / r.width * 100)).toFixed(2),
      y: +Math.min(100, Math.max(0, (e.clientY - r.top) / r.height * 100)).toFixed(2)
    };
  }

  /* ---------- Блок с описанием ---------- */
  function openCard(p) {
    current = p;
    card.hidden = false;
    $('view').hidden = EDIT;
    $('form').hidden = !EDIT;

    if (EDIT) {
      $('f-title').value = p.title || '';
      $('f-text').value = p.text || '';
      $('f-image').value = p.image || '';
      $('f-file').value = '';
    } else {
      $('view-title').textContent = p.title || '';
      $('view-text').textContent = p.text || '';
      $('view-img').hidden = !p.image;
      if (p.image) {
        $('view-img').src = p.image;
        $('view-img').alt = p.title || '';
      }
    }
    render();
  }

  function closeCard() {
    current = null;
    card.hidden = true;
    render();
  }

  $('card-close').addEventListener('click', closeCard);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeCard(); });
  frame.addEventListener('click', function (e) {
    if (dragged || e.target.closest('.zoom-ctl') || e.target.closest('.point')) return;
    closeCard();
  });

  /* ---------- Режим редактора ---------- */
  function enablePointDrag(el, p) {
    var start = null;
    el.addEventListener('pointerdown', function (e) {
      e.stopPropagation();
      start = { x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', function (e) {
      if (!start) return;
      if (!el.dataset.moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4) return;
      el.dataset.moved = '1';
      var pos = toPercent(e);
      p.x = pos.x; p.y = pos.y;
      el.style.left = p.x + '%';
      el.style.top = p.y + '%';
      dirty = true;
    });
    function stop() { start = null; }
    el.addEventListener('pointerup', stop);
    el.addEventListener('pointercancel', stop);
  }

  if (EDIT) {
    document.body.classList.add('edit');
    $('editbar').hidden = false;

    frame.addEventListener('dblclick', function (e) {
      if (e.target.closest('.point') || e.target.closest('.zoom-ctl')) return;
      var pos = toPercent(e);
      var p = { x: pos.x, y: pos.y, title: 'Новая точка', text: '', image: '' };
      POINTS.push(p);
      dirty = true;
      openCard(p);
    });

    function bind(id, key) {
      $(id).addEventListener('input', function (e) {
        if (!current) return;
        current[key] = e.target.value;
        dirty = true;
      });
    }
    bind('f-title', 'title');
    bind('f-text', 'text');
    bind('f-image', 'image');

    $('f-file').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file || !current) return;
      current.image = 'images/' + file.name;
      $('f-image').value = current.image;
      dirty = true;
    });

    $('f-delete').addEventListener('click', function () {
      if (!current || !confirm('Удалить эту точку?')) return;
      var i = POINTS.indexOf(current);
      if (i > -1) POINTS.splice(i, 1);
      dirty = true;
      closeCard();
    });

    $('download').addEventListener('click', function () {
      var link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([JSON.stringify(POINTS, null, 2) + '\n'], { type: 'application/json' }));
      link.download = 'points.json';
      link.click();
      setTimeout(function () { URL.revokeObjectURL(link.href); }, 2000);
      dirty = false;
    });

    window.addEventListener('beforeunload', function (e) {
      if (dirty) { e.preventDefault(); e.returnValue = ''; }
    });
  }

  /* ---------- Старт ---------- */
  resetView();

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
      $('loaderr').hidden = false;
      console.error('points.json:', err);
    });
})();
