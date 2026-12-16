// Lossless PDF packaging for upright RGB JPEGs produced by canvas.toBlob().
// Keep each JPEG as a Blob part so export never needs a second decoded book.
(() => {
  'use strict';

  function titleHex(value) {
    let hex = 'FEFF'; // UTF-16BE, including paired surrogates.
    const text = Array.from(String(value || 'Buchscan')).slice(0, 2048).join('');
    for (let i = 0; i < text.length; i++) {
      hex += text.charCodeAt(i).toString(16).padStart(4, '0');
    }
    return '<' + hex + '>';
  }

  globalThis.bookPDF = function bookPDF(pages, title, chapters = []) {
    if (!Array.isArray(pages) || !pages.length) {
      throw new Error('Füge zuerst eine Buchseite hinzu.');
    }
    if (!Array.isArray(chapters) || chapters.some(item =>
      !item || !Number.isInteger(item.start) || item.start < 0 || item.start >= pages.length ||
      typeof item.title !== 'string' || !item.title.trim())) {
      throw new Error('Prüfe für jedes Kapitel den Titel und die Startseite.');
    }
    const bookmarks = chapters.slice().sort((a, b) => a.start - b.start);
    const pageId = i => 4 + 3 * i;
    const root = pageId(pages.length); // First free object after all page triples.
    const chunks = [];
    const offsets = [0];
    let bytes = 0;
    // All strings here are ASCII. Binary content stays in Blob / Uint8Array.
    function append(part) {
      bytes += part.size ?? part.length;
      if (bytes > 9999999999) {
        throw new Error('Diese PDF ist zu groß. Exportiere das Buch in mehreren Teilen.');
      }
      chunks.push(part);
    }
    function object(id, content) {
      offsets[id] = bytes;
      append(id + ' 0 obj\n' + content + '\nendobj\n');
    }
    append('%PDF-1.4\n');
    append(new Uint8Array([37, 226, 227, 207, 211, 10]));
    const outlines = bookmarks.length ? ' /Outlines ' + root + ' 0 R /PageMode /UseOutlines' : '';
    object(1, '<< /Type /Catalog /Pages 2 0 R' + outlines + ' >>');
    const kids = pages.map((_, i) => pageId(i) + ' 0 R').join(' ');
    object(2, '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + kids + '] >>');
    object(3, '<< /Title ' + titleHex(title) + ' >>');

    for (let i = 0; i < pages.length; i++) {
      const { blob, width, height, format } = pages[i] || {};
      if (!(blob instanceof Blob) || !blob.size ||
          (blob.type && !/^image\/jpe?g$/i.test(blob.type)) ||
          ![width, height].every(n => Number.isInteger(n) && n > 0 && n <= 65535)) {
        throw new Error('Seite ' + (i + 1) + ' konnte nicht als JPEG gelesen werden.');
      }
      const id = pageId(i);
      const mm = format==='a4'?[210,297]:format==='a5'?[148,210]:null;
      if(mm&&width>height)mm.reverse();
      const scale = 297 / Math.max(width, height);
      const w = ((mm?mm[0]:width*scale)*72/25.4).toFixed(4);
      const h = ((mm?mm[1]:height*scale)*72/25.4).toFixed(4);
      object(id, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + w + ' ' + h +
        '] /Resources << /XObject << /Im ' + (id + 2) + ' 0 R >> >> /Contents ' +
        (id + 1) + ' 0 R >>');
      const draw = 'q\n' + w + ' 0 0 ' + h + ' 0 0 cm\n/Im Do\nQ\n';
      object(id + 1, '<< /Length ' + draw.length + ' >>\nstream\n' + draw + 'endstream');
      offsets[id + 2] = bytes;
      append((id + 2) + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + width +
        ' /Height ' + height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 ' +
        '/Filter /DCTDecode /Length ' + blob.size + ' >>\nstream\n');
      append(blob);
      append('\nendstream\nendobj\n');
    }
    if (bookmarks.length) {
      const last = root + bookmarks.length;
      object(root, '<< /Type /Outlines /First ' + (root + 1) + ' 0 R /Last ' + last +
        ' 0 R /Count ' + bookmarks.length + ' >>');
      bookmarks.forEach(({ title, start }, index) => {
        const id = root + 1 + index;
        const prev = index ? ' /Prev ' + (id - 1) + ' 0 R' : '';
        const next = id < last ? ' /Next ' + (id + 1) + ' 0 R' : '';
        object(id, '<< /Title ' + titleHex(title) + ' /Parent ' + root + ' 0 R' + prev +
          next + ' /Dest [' + pageId(start) + ' 0 R /Fit] >>');
      });
    }
    const xref = bytes;
    append('xref\n0 ' + offsets.length + '\n0000000000 65535 f \n');
    for (let i = 1; i < offsets.length; i++) {
      append(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
    }
    append('trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R /Info 3 0 R >>\n' +
      'startxref\n' + xref + '\n%%EOF\n');
    return new Blob(chunks, { type: 'application/pdf' });
  };
})();
