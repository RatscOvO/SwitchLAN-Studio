(function (root) {
  'use strict';

  // QR Code Model 2, byte mode, level M, versions 1–22.
  // Block groups are count, total codewords, data codewords.
  const blocks = [
    [1,26,16], [1,44,28], [1,70,44], [2,50,32], [2,67,43], [4,43,27], [4,49,31],
    [2,60,38,2,61,39], [3,58,36,2,59,37], [4,69,43,1,70,44], [1,80,50,4,81,51],
    [6,58,36,2,59,37], [8,59,37,1,60,38], [4,64,40,5,65,41], [5,65,41,5,66,42],
    [7,73,45,3,74,46], [10,74,46,1,75,47], [9,69,43,4,70,44], [3,70,44,11,71,45],
    [3,67,41,13,68,42], [17,68,42], [17,74,46]
  ];
  const align = [
    [], [6,18], [6,22], [6,26], [6,30], [6,34], [6,22,38], [6,24,42], [6,26,46],
    [6,28,50], [6,30,54], [6,32,58], [6,34,62], [6,26,46,66], [6,26,48,70],
    [6,26,50,74], [6,30,54,78], [6,30,56,82], [6,30,58,86], [6,34,62,90],
    [6,28,50,72,94], [6,26,50,74,98]
  ];
  const limit = 768;

  function multiply(a, b) {
    let value = 0;
    while (b > 0) {
      if (b & 1) value ^= a;
      a <<= 1;
      if (a & 256) a ^= 285;
      b >>>= 1;
    }
    return value;
  }

  function ecc(data, size) {
    let polynomial = [1], alpha = 1;
    for (let i = 0; i < size; i++) {
      const next = [...polynomial, 0];
      for (let j = 0; j < polynomial.length; j++) next[j + 1] ^= multiply(polynomial[j], alpha);
      polynomial = next;
      alpha = multiply(alpha, 2);
    }

    const remainder = new Uint8Array(size);
    for (const byte of data) {
      const factor = byte ^ remainder[0];
      remainder.copyWithin(0, 1);
      remainder[size - 1] = 0;
      for (let i = 0; i < size; i++) remainder[i] ^= multiply(polynomial[i + 1], factor);
    }
    return remainder;
  }

  function plan(bytes) {
    const utf8 = bytes.some(byte => byte > 127);
    for (const [index, groups] of blocks.entries()) {
      const parts = [];
      for (let i = 0; i < groups.length; i += 3) {
        for (let j = 0; j < groups[i]; j++) parts.push({ total: groups[i + 1], size: groups[i + 2] });
      }
      const width = index < 9 ? 8 : 16;
      const capacity = parts.reduce((sum, part) => sum + part.size, 0);
      if (bytes.length < 2 ** width && bytes.length * 8 + 4 + width + (utf8 ? 12 : 0) <= capacity * 8)
        return { version: index + 1, parts, width, capacity, utf8 };
    }
    throw new RangeError('二维码内容过长');
  }

  function interleave(bytes, layout) {
    const bits = [];
    const put = (value, count) => { for (let i = count - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
    if (layout.utf8) { put(7, 4); put(26, 8); } // ECI assignment 26 is UTF-8.
    put(4, 4);
    put(bytes.length, layout.width);
    for (const byte of bytes) put(byte, 8);
    put(0, Math.min(4, layout.capacity * 8 - bits.length));
    put(0, (8 - bits.length % 8) % 8);

    const data = [];
    for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((acc, bit) => (acc << 1) | bit, 0));
    for (let pad = 0; data.length < layout.capacity; pad++) data.push(pad % 2 === 0 ? 236 : 17);

    let offset = 0;
    const chunks = layout.parts.map(({ total, size }) => {
      const chunk = data.slice(offset, offset + size);
      offset += size;
      return { data: chunk, ecc: ecc(chunk, total - size) };
    });
    const result = [];
    for (const kind of ['data', 'ecc']) {
      const width = Math.max(...chunks.map(chunk => chunk[kind].length));
      for (let i = 0; i < width; i++) for (const chunk of chunks) if (i < chunk[kind].length) result.push(chunk[kind][i]);
    }
    return result;
  }

  function formatBits(mask) {
    let value = mask << 10; // Level M format bits are 00.
    for (let bit = 12; bit >= 10; bit--) if ((value >>> bit) & 1) value ^= 0x537 << (bit - 10);
    return ((mask << 10) | value) ^ 0x5412;
  }

  function matrix(version, data, mask) {
    const size = version * 4 + 17;
    const rows = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
    const set = (x, y, dark) => { if (x >= 0 && x < size && y >= 0 && y < size) rows[y][x] = Number(dark); };

    for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    for (const [x, y] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        set(x + dx, y + dy, ring !== 2 && ring !== 4);
      }
    }
    const centers = align[version - 1], far = centers[centers.length - 1];
    for (const x of centers) for (const y of centers) {
      if ((x === 6 && (y === 6 || y === far)) || (x === far && y === 6)) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++)
        set(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }

    const format = formatBits(mask);
    for (let i = 0; i < 15; i++) {
      const value = (format >>> i) & 1;
      if (i < 6) set(8, i, value);
      else if (i < 8) set(8, i + 1, value);
      else set(i === 8 ? 7 : 14 - i, 8, value);
      if (i < 8) set(size - 1 - i, 8, value);
      else set(8, size - 15 + i, value);
    }
    set(8, size - 8, true);

    if (version >= 7) {
      let remainder = version << 12;
      for (let bit = 17; bit >= 12; bit--) if ((remainder >>> bit) & 1) remainder ^= 0x1f25 << (bit - 12);
      const code = (version << 12) | remainder;
      for (let i = 0; i < 18; i++) {
        const a = size - 11 + i % 3, b = Math.floor(i / 3), value = (code >>> i) & 1;
        set(a, b, value);
        set(b, a, value);
      }
    }

    const maskAt = [
      (x,y)=>(x+y)%2===0, (x,y)=>y%2===0, (x,y)=>x%3===0, (x,y)=>(x+y)%3===0,
      (x,y)=>(Math.floor(y/2)+Math.floor(x/3))%2===0, (x,y)=>x*y%2+x*y%3===0,
      (x,y)=>(x*y%2+x*y%3)%2===0, (x,y)=>((x+y)%2+x*y%3)%2===0
    ][mask];
    let offset = 0, upward = true;
    for (let right = size - 1; right > 0; right -= 2) {
      if (right === 6) right--;
      for (let i = 0; i < size; i++) {
        const y = upward ? size - 1 - i : i;
        for (let x = right; x >= right - 1; x--) {
          if (rows[y][x] !== -1) continue;
          const bit = (data[offset >>> 3] >>> (7 - offset % 8)) & 1;
          set(x, y, bit ^ Number(maskAt(x, y)));
          offset++;
        }
      }
      upward = !upward;
    }
    return rows;
  }

  function penalty(rows) {
    const size = rows.length;
    let score = 0, dark = 0;
    for (let i = 0; i < size; i++) {
      dark += rows[i].reduce((sum, bit) => sum + bit, 0);
      const column = rows.map(row => row[i]).join('');
      for (const line of [rows[i].join(''), column]) {
        for (const run of line.match(/0{5,}|1{5,}/g) || []) score += run.length - 2;
        for (let j = 0; j + 11 <= size; j++) {
          const snippet = line.slice(j, j + 11);
          if (snippet === '10111010000' || snippet === '00001011101') score += 40;
        }
      }
      if (i) for (let j = 1; j < size; j++)
        if (rows[i][j] === rows[i][j - 1] && rows[i][j] === rows[i - 1][j] && rows[i][j] === rows[i - 1][j - 1])
          score += 3;
    }
    return score + Math.floor(Math.abs(dark * 20 / (size * size) - 10)) * 10;
  }

  function svg(text) {
    const bytes = new TextEncoder().encode(text);
    if (!bytes.length || bytes.length > limit) throw new RangeError('请输入 1–' + limit + ' 个 UTF-8 字节');
    const layout = plan(bytes), data = interleave(bytes, layout);
    let rows, best = Infinity;
    for (let mask = 0; mask < 8; mask++) {
      const candidate = matrix(layout.version, data, mask), score = penalty(candidate);
      if (score < best) { rows = candidate; best = score; }
    }

    const quiet = 4, size = rows.length + 2 * quiet;
    const path = [];
    for (const [y, row] of rows.entries()) {
      for (let x = 0; x < row.length;) {
        if (!row[x]) { x++; continue; }
        const start = x;
        while (row[x]) x++;
        const width = x - start;
        path.push(`M${start + quiet} ${y + quiet}h${width}v1h-${width}z`);
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="二维码" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${path.join('')}" fill="#000"/></svg>`;
  }

  root.SL_QR = Object.freeze({ svg, limit });
})(globalThis);
