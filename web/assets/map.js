/* Bản đồ dùng chung: VIEMAP.render(phần tử, danh sách id được phép hoặc null) */
(function () {
  var geoP = null;
  function geo() { return geoP || (geoP = VIE.load("actors.geojson")); }

  /* Nền không chữ: mọi nhãn do trang tự vẽ bằng tiếng Việt hoặc tiếng Anh,
     để không hiện tên địa phương bằng tiếng nước ngoài và luôn thể hiện chủ quyền với Hoàng Sa, Trường Sa. */
  var TILE = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/{style}/MapServer/tile/{z}/{y}/{x}";
  var ATTR = '&copy; <a href="https://www.esri.com/">Esri</a>, HERE, Garmin, &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
  /* Nền sáng khi nhìn toàn vùng: Ocean Base có màu đất, độ sâu biển và bãi cạn, không chữ.
     Nền này chỉ có dữ liệu đất liền tới mức phóng 10, nên từ 11 trở lên dùng lại nền xám. */
  var OCEAN = "https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}";
  var OCEAN_ATTR = '&copy; <a href="https://www.esri.com/">Esri</a>, Garmin, GEBCO, NOAA NGDC';
  var OCEAN_MAX_ZOOM = 10;
  /* Các đảo, đá chính của hai quần đảo, [vĩ độ, kinh độ] gần đúng: nền không vẽ đảo nhỏ ở mức thu nhỏ nên trang tự chấm. */
  var ISLANDS = [
    [16.834, 112.339], [16.667, 112.729], [16.983, 112.267], [17.083, 111.500], [16.534, 111.607], [16.513, 111.578],
    [16.450, 111.508], [16.467, 111.733], [16.050, 111.767], [15.783, 111.200],
    [11.430, 114.331], [11.453, 114.354], [11.054, 114.284], [10.680, 114.420], [10.377, 114.365], [10.377, 114.479],
    [10.180, 114.361], [10.060, 113.850], [9.884, 114.329], [9.770, 114.250], [8.960, 113.690], [8.645, 111.918],
    [7.890, 112.910], [10.810, 115.820], [10.730, 115.800]
  ];

  /* Trung tâm hành chính của 34 tỉnh, thành (Nghị quyết 202/2025/QH15), [vĩ độ, kinh độ] gần đúng. Tên lấy theo VIE.regionLabel. */
  var PROVINCES = {
    "ha-noi": [21.028, 105.854], "ho-chi-minh": [10.776, 106.701], "hai-phong": [20.845, 106.688], "da-nang": [16.054, 108.202],
    "hue": [16.464, 107.591], "can-tho": [10.045, 105.747], "an-giang": [10.013, 105.081], "bac-ninh": [21.273, 106.195],
    "ca-mau": [9.177, 105.152], "cao-bang": [22.666, 106.258], "dak-lak": [12.667, 108.050], "dien-bien": [21.386, 103.023],
    "dong-nai": [10.957, 106.843], "dong-thap": [10.360, 106.360], "gia-lai": [13.782, 109.219], "ha-tinh": [18.343, 105.906],
    "hung-yen": [20.646, 106.051], "khanh-hoa": [12.239, 109.197], "lai-chau": [22.396, 103.458], "lam-dong": [11.940, 108.458],
    "lang-son": [21.854, 106.762], "lao-cai": [21.723, 104.911], "nghe-an": [18.680, 105.681], "ninh-binh": [20.251, 105.975],
    "phu-tho": [21.323, 105.402], "quang-ngai": [15.121, 108.804], "quang-ninh": [20.952, 107.080], "quang-tri": [17.469, 106.622],
    "son-la": [21.326, 103.919], "tay-ninh": [10.536, 106.414], "thai-nguyen": [21.594, 105.848], "thanh-hoa": [19.807, 105.785],
    "tuyen-quang": [21.824, 105.214], "vinh-long": [10.254, 105.972]
  };
  /* Nhãn luôn hiện: chủ quyền biển đảo và Biển Đông. Tên các nước đã có sẵn trên nền ở mức thu nhỏ. */
  var FIXED = [
    { ll: [17.50, 112.00], cls: "isl", vi: "Quần đảo Hoàng Sa (Việt Nam)", en: "Hoang Sa Archipelago (Vietnam)" },
    { ll: [12.05, 114.40], cls: "isl", vi: "Quần đảo Trường Sa (Việt Nam)", en: "Truong Sa Archipelago (Vietnam)" },
    { ll: [13.20, 112.60], cls: "sea", vi: "Biển Đông", en: "East Sea" }
  ];
  var PROVINCE_MIN_ZOOM = 7;

  function dark() {
    var t = document.documentElement.getAttribute("data-theme");
    if (t) return t === "dark";
    return !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  }
  function setText(m, text) { m._vieT = text; if (m._icon) m._icon.textContent = text; }
  function label(ll, cls) {
    var m = L.marker(ll, { interactive: false, keyboard: false, icon: L.divIcon({ className: "map-lbl " + cls, html: "", iconSize: null }) });
    m.on("add", function () { setText(m, m._vieT || ""); });
    return m;
  }

  function setup(el) {
    var map = L.map(el, { scrollWheelZoom: false, minZoom: 4, maxZoom: 16, maxBounds: [[2, 96], [27, 121]], maxBoundsViscosity: 0.8 }).setView([16.0, 108.2], 6);
    var base = L.tileLayer(TILE.replace("{style}", dark() ? "World_Dark_Gray_Base" : "World_Light_Gray_Base"), { maxZoom: 16, attribution: ATTR });
    var ocean = L.tileLayer(OCEAN, { maxZoom: OCEAN_MAX_ZOOM, attribution: OCEAN_ATTR });
    L.layerGroup(ISLANDS.map(function (ll) {
      return L.circleMarker(ll, { radius: 3, weight: 1.5, color: "#1F3B3D", fillColor: "#F4F1E8", fillOpacity: 1, interactive: false });
    })).addTo(map);
    var fixed = FIXED.map(function (x) { var m = label(x.ll, x.cls); m._vie = x; return m.addTo(map); });
    var prov = Object.keys(PROVINCES).map(function (id) { var m = label(PROVINCES[id], "prov"); m._vieId = id; return m; });
    var provLayer = L.layerGroup(prov);
    function relabel() {
      var en = VIE.lang() === "en";
      fixed.forEach(function (m) { setText(m, en ? m._vie.en : m._vie.vi); });
      prov.forEach(function (m) { setText(m, VIE.regionLabel(m._vieId)); });
    }
    /* Sáng: Ocean Base tới mức 10, nền xám từ 11. Tối: luôn nền xám đậm. */
    function useOcean() { return !dark() && map.getZoom() <= OCEAN_MAX_ZOOM; }
    function pickBase() {
      var on = useOcean();
      if (on) { ocean.addTo(map); base.remove(); } else { base.addTo(map); ocean.remove(); }
    }
    function zoomed() { if (map.getZoom() >= PROVINCE_MIN_ZOOM) provLayer.addTo(map); else provLayer.remove(); pickBase(); }
    function retheme() { base.setUrl(TILE.replace("{style}", dark() ? "World_Dark_Gray_Base" : "World_Light_Gray_Base")); pickBase(); }
    relabel(); zoomed();
    map.on("zoomend", zoomed);
    document.addEventListener("vie:lang", relabel);
    new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    if (window.matchMedia) { var mq = window.matchMedia("(prefers-color-scheme: dark)"); if (mq.addEventListener) mq.addEventListener("change", retheme); }
    el._layer = L.layerGroup().addTo(map);
    return map;
  }

  window.VIEMAP = {
    render: function (el, ids, note) {
      return geo().then(function (g) {
        if (!window.L) { el.textContent = ""; return 0; }
        var allow = ids ? new Set(ids) : null;
        var feats = g.features.filter(function (f) { return !allow || allow.has(f.properties.id); });
        if (!el._map) el._map = setup(el);
        var map = el._map; el._layer.clearLayers();
        var css = getComputedStyle(document.documentElement);
        var sea = css.getPropertyValue("--sea").trim() || "#0B6E69", sun = css.getPropertyValue("--sun").trim() || "#E9A800";
        var b = [];
        feats.forEach(function (f) {
          var c = f.geometry.coordinates, p = f.properties, ll = [c[1], c[0]];
          var m = L.circleMarker(ll, { radius: p.precision === "ward" ? 7 : 9, weight: 2, color: "#102A2C", fillColor: p.precision === "ward" ? sun : sea, fillOpacity: .9 });
          var d = document.createElement("div"), a = document.createElement("a"); a.href = VIE.root + (p.url || ("to-chuc/" + p.id + "/"));
          a.textContent = VIE.name({ name: { vi: p.name, en: p.name_en } });
          d.append(a, document.createElement("br"), VIE.el("span", "muted", VIE.typeLabel(p.type) + (p.precision === "ward" ? " (" + VIE.t("by_ward") + ")" : "")));
          m.bindPopup(d); m.addTo(el._layer); b.push(ll);
        });
        setTimeout(function () { map.invalidateSize(); if (b.length) map.fitBounds(b, { padding: [40, 40], maxZoom: 13 }); }, 50);
        if (note) note.textContent = VIE.lang() === "en"
          ? feats.length + " of " + (ids ? ids.length : g.features.length) + " results have a location. Add an address to a profile to put it on the map."
          : feats.length + " trên " + (ids ? ids.length : g.features.length) + " kết quả có vị trí. Bổ sung địa chỉ vào hồ sơ để hiện trên bản đồ.";
        return feats.length;
      });
    }
  };
})();
