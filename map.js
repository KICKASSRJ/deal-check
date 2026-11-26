(function () {
  "use strict";
  var API_KEY = "AIzaSyCVNIB_r5_JyiYTvwYOpIOXRVNVnIzbNNs";   // browser key, limited to this website in Google Cloud
  var $ = function (id) { return document.getElementById(id); };

  // ---- Read the place from the address bar (set by "Expand map" on the main page) ----
  var q = new URLSearchParams(location.search);
  var lat = parseFloat(q.get("lat")), lng = parseFloat(q.get("lng"));
  var addr = String(q.get("addr") || "").slice(0, 200);
  var type = ["roadmap", "satellite", "hybrid"].indexOf(q.get("type")) > -1 ? q.get("type") : "roadmap";
  $("wAddr").textContent = addr;
  if (addr) document.title = addr + " | Deal Check map";

  $("wClose").addEventListener("click", function () {
    window.close();
    setTimeout(function () { location.href = "./"; }, 250);   // if the browser refuses to close the tab, go back to the app
  });

  // ---- Side panel: the report snapshot saved by the main page ----
  function mk(tag, text, cls) { var e = document.createElement(tag); if (text !== undefined && text !== null) e.textContent = String(text); if (cls) e.className = cls; return e; }
  function rows(box, list) {
    var dl = mk("dl"); (list || []).forEach(function (p) { dl.appendChild(mk("dt", p[0])); dl.appendChild(mk("dd", p[1])); }); box.appendChild(dl);
  }
  function renderPanel() {
    var ctx = null;
    try { ctx = JSON.parse(localStorage.getItem("dcMapCtx") || "null"); } catch (e) {}
    ["sKpis", "sDetails", "sRent", "sNrs"].forEach(function (id) { $(id).textContent = ""; });
    $("sAddr").textContent = (ctx && ctx.addr) || addr || "Property";
    $("sArea").textContent = (ctx && ctx.area) || "";
    if (!ctx) { $("sDetails").appendChild(mk("p", "Open this window from a property with Expand map to see its report here.", "snone")); return; }
    var k = ctx.kpis || {};
    [["Layout", k.layout], ["Living area", k.area], ["Median rent", k.rent], ["Neighbourhood", k.grade]].forEach(function (x) {
      var c = mk("div", null, "skpi"); c.appendChild(mk("span", x[0])); c.appendChild(mk("b", x[1] || "—")); $("sKpis").appendChild(c);
    });
    if (ctx.details && ctx.details.length) rows($("sDetails"), ctx.details); else $("sDetails").appendChild(mk("p", "Not loaded yet.", "snone"));
    if (ctx.rent && ctx.rent.big) { $("sRent").appendChild(mk("p", ctx.rent.big, "sbig")); rows($("sRent"), ctx.rent.rows); }
    else $("sRent").appendChild(mk("p", "Not checked yet. Use Check rents on the main page.", "snone"));
    if (ctx.nrs && ctx.nrs.score) {
      $("sNrs").appendChild(mk("p", ctx.nrs.grade + "  " + ctx.nrs.score, "sbig"));
      rows($("sNrs"), (ctx.nrs.factors || []).map(function (f) { return [f[0], f[1]]; }));
    } else $("sNrs").appendChild(mk("p", "Not available yet. It runs on the main page for each address.", "snone"));
  }
  renderPanel();
  window.addEventListener("storage", function (e) { if (e.key === "dcMapCtx") renderPanel(); });

  function fail(msg) { var m = $("wMsg"); m.textContent = msg; m.hidden = false; }
  if (!(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180)) { fail("No location was given. Close this window and use Expand map from a property."); return; }

  // ---- Load Google Maps ----
  var s = document.createElement("script");
  window.__ready = function () { start().catch(function () { fail("Could not start the map."); }); };
  window.gm_authFailure = function () { fail("Google rejected the map key. Check the key's website and API settings."); };
  s.src = "https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(API_KEY) + "&callback=__ready&loading=async";
  s.onerror = function () { fail("Could not load Google Maps. Check your connection."); };
  document.head.appendChild(s);

  var map, geo, mode = null, path = [], line = null, poly = null, dots = [], labels = [];

  async function start() {
    await google.maps.importLibrary("maps");
    geo = (await google.maps.importLibrary("geometry")).spherical;
    var pos = { lat: lat, lng: lng };
    map = new google.maps.Map($("wmap"), {
      center: pos, zoom: 19, mapTypeId: type, tilt: 0,
      zoomControl: true, gestureHandling: "greedy",   // scroll wheel and drag work straight away; zoom out to see the whole city and beyond
      mapTypeControl: true, streetViewControl: true, fullscreenControl: false, rotateControl: false,
      mapTypeControlOptions: { mapTypeIds: ["roadmap", "satellite", "hybrid"] }
    });
    new google.maps.Marker({ position: pos, map: map, title: addr || "Property" });
    // North arrow sits in the map's own control layer
    try { var n = $("north"); n.classList.add("incontrol"); map.controls[google.maps.ControlPosition.LEFT_TOP].push(n); } catch (e) {}
    map.addListener("heading_changed", function () {
      var hd = map.getHeading ? (map.getHeading() || 0) : 0;
      $("northSvg").style.transform = "rotate(" + (-hd) + "deg)";
    });
    map.addListener("click", function (ev) { if (mode) addPoint(ev.latLng); });
  }

  // ---- Quick views ----
  $("vHome").addEventListener("click", function () { if (!map) return; map.setCenter({ lat: lat, lng: lng }); map.setZoom(19); });
  $("vCity").addEventListener("click", function () { if (!map) return; map.setCenter({ lat: lat, lng: lng }); map.setZoom(12); });

  // ---- Measuring ----
  var fmt = function (n, d) { return n.toLocaleString("en-US", { maximumFractionDigits: d || 0 }); };
  function feetText(m) {
    var ft = m * 3.28084;
    return ft < 1000 ? fmt(ft) + " ft (" + fmt(m) + " m)" : fmt(ft / 5280, 2) + " mi (" + fmt(m / 1000, 2) + " km), " + fmt(ft) + " ft";
  }
  function areaText(m2) {
    var ft2 = m2 * 10.7639;
    return fmt(ft2) + " sq ft (" + fmt(m2) + " sq m)" + (ft2 >= 4356 ? ", " + fmt(ft2 / 43560, 2) + " acres" : "");
  }
  // Short text shown on the map next to the line, like Google Maps' own measure tool
  function feetShort(m) { var ft = m * 3.28084; return ft < 1000 ? fmt(ft) + " ft" : fmt(ft / 5280, 2) + " mi"; }
  function areaShort(m2) { var ft2 = m2 * 10.7639; return fmt(ft2) + " sq ft" + (ft2 >= 4356 ? " (" + fmt(ft2 / 43560, 2) + " ac)" : ""); }
  function clearLabels() { labels.forEach(function (l) { l.setMap(null); }); labels = []; }
  function putLabel(ll, text, strong) {
    labels.push(new google.maps.Marker({
      position: ll, map: map, clickable: false, zIndex: strong ? 1001 : 1000,
      icon: { path: google.maps.SymbolPath.CIRCLE, scale: 0 },
      label: { text: text, className: "mlabel" + (strong ? " strong" : ""), color: "#b3261e", fontWeight: "600", fontSize: "12px" }
    }));
  }
  function setMode(m) {
    mode = (mode === m) ? null : m;
    $("mDist").setAttribute("aria-pressed", String(mode === "dist"));
    $("mArea").setAttribute("aria-pressed", String(mode === "area"));
    if (map) map.setOptions({ draggableCursor: mode ? "crosshair" : null });
    clear();
    $("wRead").textContent = mode === "dist" ? "Click points along the route. The distance adds up as you go."
      : mode === "area" ? "Click the corners of the shape. Needs at least 3 points."
      : "Pick a tool, then click points on the map.";
  }
  function clear() {
    path = [];
    if (line) { line.setMap(null); line = null; }
    if (poly) { poly.setMap(null); poly = null; }
    dots.forEach(function (d) { d.setMap(null); }); dots = [];
    clearLabels();
  }
  function addPoint(ll) {
    path.push(ll);
    dots.push(new google.maps.Marker({ position: ll, map: map, clickable: false, icon: { path: google.maps.SymbolPath.CIRCLE, scale: 5, fillColor: "#ffffff", fillOpacity: 1, strokeColor: "#b3261e", strokeWeight: 2 } }));
    redraw();
  }
  function redraw() {
    var opts = { strokeColor: "#b3261e", strokeWeight: 3, clickable: false, map: map };
    if (mode === "dist") {
      if (!line) line = new google.maps.Polyline(opts);
      line.setPath(path);
      clearLabels();
      for (var i = 1; i < path.length; i++) putLabel(path[i], feetShort(geo.computeLength(path.slice(0, i + 1))), i === path.length - 1);
      $("wRead").textContent = path.length < 2 ? "Click another point." : "Distance: " + feetText(geo.computeLength(path));
    } else if (mode === "area") {
      if (!poly) poly = new google.maps.Polygon(Object.assign({ fillColor: "#b3261e", fillOpacity: 0.18 }, opts));
      poly.setPath(path);
      clearLabels();
      if (path.length >= 3) {
        var cl = 0, cg = 0; path.forEach(function (p) { cl += p.lat(); cg += p.lng(); });
        putLabel({ lat: cl / path.length, lng: cg / path.length }, areaShort(geo.computeArea(path)), true);
      }
      $("wRead").textContent = path.length < 3 ? "Click at least " + (3 - path.length) + " more point" + (path.length === 2 ? "." : "s.")
        : "Area: " + areaText(geo.computeArea(path)) + ". Perimeter: " + feetText(geo.computeLength(path.concat([path[0]])));
    }
  }
  $("mDist").addEventListener("click", function () { setMode("dist"); });
  $("mArea").addEventListener("click", function () { setMode("area"); });
  $("mUndo").addEventListener("click", function () {
    if (!path.length) return;
    path.pop(); var d = dots.pop(); if (d) d.setMap(null);
    if (!path.length) { clearLabels(); if (line) { line.setMap(null); line = null; } if (poly) { poly.setMap(null); poly = null; } $("wRead").textContent = "Click points on the map."; }
    else redraw();
  });
  $("mClear").addEventListener("click", function () {
    clear();
    $("wRead").textContent = mode ? "Cleared. Click points on the map." : "Pick a tool, then click points on the map.";
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && mode) setMode(mode); });
})();
