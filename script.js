/* Логика карты: загрузка точек из points.json, прокрутка, блок с описанием, режим редактора. */
(function () {
  'use strict';

  var EDIT = new URLSearchParams(location.search).get('edit') === '1';
  var $ = function (id) { return document.getElementById(id); };

  var viewport = $('viewport');
  var stage = $('stage');
  var mapImg = $('map');
  var card = $('card');

  var POINTS = [];
  var current = null;
  var dirty = false;
  var dragged = false;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ---------- Заглушка, если картинки карты нет ---------- */
  function noMap() { stage.classList.add('no-map'); }
  mapImg.addEventListener('error', noMap);
  if (mapImg.complete && mapImg.naturalWidth === 0) noMap();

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
        if (el.dataset.moved) { delete el.dataset.moved; return; }
        openCard(p);
      });

      if (EDIT) enablePointDrag(el, p);
      stage.appendChild(el);
    });
  }

  function toPercent(e) {
    var r = stage.getBoundingClientRect();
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
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeCard();
  });
  stage.addEventListener('click', function () {
    if (!dragged) closeCard();
  });

  /* ---------- Прокрутка карты ---------- */
  var pan = null;

  viewport.addEventListener('pointerdown', function (e) {
    dragged = false;
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    if (e.target.closest('.point')) return;
    pan = { x: e.clientX, left: viewport.scrollLeft };
  });

  window.addEventListener('pointermove', function (e) {
    if (!pan) return;
    var dx = e.clientX - pan.x;
    if (Math.abs(dx) > 5) {
      dragged = true;
      viewport.classList.add('grabbing');
    }
    if (dragged) viewport.scrollLeft = pan.left - dx;
  });

  window.addEventListener('pointerup', function () {
    pan = null;
    viewport.classList.remove('grabbing');
  });

  function step(dir) {
    viewport.scrollBy({ left: dir * viewport.clientWidth * 0.6, behavior: 'smooth' });
  }
  $('left').addEventListener('click', function () { step(-1); });
  $('right').addEventListener('click', function () { step(1); });

  /* ---------- Перетаскивание точки в редакторе ---------- */
  function enablePointDrag(el, p) {
    var start = null;

    el.addEventListener('pointerdown', function (e) {
      start = { x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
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
    $('editbar').hidden = false;

    stage.addEventListener('dblclick', function (e) {
      if (e.target.closest('.point')) return;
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
      if (!current) return;
      if (!confirm('Удалить эту точку?')) return;
      var i = POINTS.indexOf(current);
      if (i > -1) POINTS.splice(i, 1);
      dirty = true;
      closeCard();
    });

    $('download').addEventListener('click', function () {
      var out = JSON.stringify(POINTS, null, 2) + '\n';
      var link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([out], { type: 'application/json' }));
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
      $('loaderr').hidden = false;
      console.error('points.json:', err);
    });

  /* Карта открывается с левого края */
  viewport.scrollLeft = 0;
})();
