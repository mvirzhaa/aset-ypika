// Interaksi kecil di sisi peramban: pemindaian QR dengan kamera dan formulir jurnal manual.
(function () {
  var sc = document.querySelector('script[src*="/static/app.js"]');
  var basePath = sc ? new URL(sc.src, location.href).pathname.replace(/\/static\/app\.js.*$/, '') : '';
  // Pemindaian kamera (BarcodeDetector tersedia di Chrome/Edge Android dan sebagian desktop)
  var btn = document.getElementById('mulaiKamera');
  if (btn) {
    var info = document.getElementById('infoKamera');
    if (!('BarcodeDetector' in window)) { info.textContent = 'Peramban ini belum mendukung pemindaian kamera; gunakan pemindai USB atau ketik nomor aset.'; }
    btn.addEventListener('click', function () {
      if (!('BarcodeDetector' in window)) return;
      var video = document.getElementById('video'); var det = new window.BarcodeDetector({ formats: ['qr_code'] });
      navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then(function (stream) {
        video.hidden = false; video.srcObject = stream; video.play(); info.textContent = 'Arahkan kamera ke kode QR label...';
        var loop = function () {
          det.detect(video).then(function (codes) {
            if (codes.length) { stream.getTracks().forEach(function (t) { t.stop(); }); location.href = basePath + '/pindai/buka?kode=' + encodeURIComponent(codes[0].rawValue); }
            else requestAnimationFrame(loop);
          }).catch(function () { requestAnimationFrame(loop); });
        };
        loop();
      }).catch(function (e) { info.textContent = 'Kamera tidak dapat dibuka: ' + e.message; });
    });
  }
  // Jurnal manual: tambah baris dan hitung total
  var tb = document.getElementById('baris');
  if (tb) {
    var fmt = function (n) { return n.toLocaleString('id-ID', { maximumFractionDigits: 2 }); };
    var hitung = function () {
      var d = 0, k = 0;
      tb.querySelectorAll('.nd').forEach(function (x) { d += Number(x.value || 0); });
      tb.querySelectorAll('.nk').forEach(function (x) { k += Number(x.value || 0); });
      document.getElementById('td').textContent = fmt(d); document.getElementById('tk').textContent = fmt(k);
      document.getElementById('tb').textContent = Math.abs(d - k) < 0.005 && d > 0 ? 'seimbang' : 'selisih ' + fmt(d - k);
    };
    tb.addEventListener('input', hitung);
    document.getElementById('tambahBaris').addEventListener('click', function () { var r = tb.rows[0].cloneNode(true); r.querySelectorAll('input').forEach(function (i) { i.value = ''; }); tb.appendChild(r); });
  }
})();
