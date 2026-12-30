function (act, y) {
  try {
    var d = document, r = d.scrollingElement || d.documentElement, S = window.__ymbShot;
    if (act === 0 && !S) {
      S = window.__ymbShot = { y: r.scrollTop, st: [], fx: [] };
      var L = d.body ? d.body.getElementsByTagName('*') : [];
      for (var i = 0; i < L.length && i < 20000; i++) {
        var p = getComputedStyle(L[i]).position;
        if (p === 'sticky' || p === '-webkit-sticky') S.st.push([L[i], L[i].style.getPropertyValue('position'), L[i].style.getPropertyPriority('position')]);
        else if (p === 'fixed') S.fx.push([L[i], L[i].style.getPropertyValue('visibility'), L[i].style.getPropertyPriority('visibility')]);
      }
      S.st.forEach(function (x) { x[0].style.setProperty('position', 'static', 'important'); });
    }
    if (act === 1 && S && y > 0) S.fx.forEach(function (x) { x[0].style.setProperty('visibility', 'hidden', 'important'); });
    if (act === 2 && S) {
      S.st.forEach(function (x) { x[0].style.setProperty('position', x[1], x[2]); });
      S.fx.forEach(function (x) { x[0].style.setProperty('visibility', x[1], x[2]); });
      y = S.y; delete window.__ymbShot;
    }
    if (S) r.scrollTo({ top: y, behavior: 'instant' });
    return { y: r.scrollTop, w: window.innerWidth, vh: r.clientHeight, h: r.scrollHeight };
  } catch (e) { return {}; }
}
