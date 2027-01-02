// A4 export. Only the selected columns reach this renderer. Use the browser's
// text shaping for Arabic, with a searchable text layer over each printed row.
(function () {
  'use strict';
  const width = 595, height = 842, scale = 2.5;
  const green = '#075637', ink = '#15332a', muted = '#496d60';
  const fonts = 'Tajawal, Arial, sans-serif';

  // All PDF syntax below is ASCII. User data is encoded as hex, never inserted
  // into PDF operators. Offsets use byte lengths, including binary JPEG streams.
  function pdfWriter(count) {
    const parts = [], offsets = [0];
    let size = 0;
    function add(piece) {
      parts.push(piece);
      size += typeof piece === 'string' ? piece.length : piece.size;
    }
    function object(id, description, stream) {
      offsets[id] = size;
      add(id + ' 0 obj\n<< ' + description);
      if (stream) {
        add(' /Length ' + (typeof stream === 'string' ? stream.length : stream.size) + ' >>\nstream\n');
        add(stream);
        add('\nendstream');
      } else add(' >>');
      add('\nendobj\n');
    }
    add('%PDF-1.7\n');
    object(1, '/Type /Catalog /Pages 2 0 R /Lang (ar)');
    const refs = Array.from({length: count}, (_, i) => (4 + 3*i) + ' 0 R').join(' ');
    object(2, '/Type /Pages /Count ' + count + ' /Kids [' + refs + ']');
    object(3, '/Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding');
    return {
      page(index, image, canvas, layer) {
        const id = 4 + 3*index;
        object(id, '/Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F 3 0 R >> /XObject << /Im ' +
          (id+1) + ' 0 R >> >> /Contents ' + (id+2) + ' 0 R');
        object(id+1, '/Type /XObject /Subtype /Image /Width ' + canvas.width + ' /Height ' + canvas.height +
          ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode', image);
        object(id+2, '', 'q 595 0 0 842 0 0 cm /Im Do Q\n' + layer.join('\n'));
      },
      finish() {
        const start = size;
        add('xref\n0 ' + offsets.length + '\n0000000000 65535 f \n');
        for (let i=1; i<offsets.length; i++) add(String(offsets[i]).padStart(10,'0') + ' 00000 n \n');
        add('trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF\n');
        return new Blob(parts, {type:'application/pdf'});
      }
    };
  }
  function searchable(value, x, y, size) {
    let bytes = '', unicode = 'FEFF';
    for (let i=0; i<value.length; i++) {
      const code = value.charCodeAt(i);
      unicode += code.toString(16).padStart(4,'0');
      bytes += code >= 32 && code <= 255 ? code.toString(16).padStart(2,'0') : '20';
    }
    return '/Span << /ActualText <' + unicode + '> >> BDC BT /F ' + size + ' Tf 3 Tr ' +
      Math.round(x) + ' ' + Math.round(height-y) + ' Td <' + bytes + '> Tj ET EMC';
  }

  window.UNEMMemberPDF = async function (rows, progress) {
    const [header,...items] = rows;
    const widths = {2:[105,430],4:[85,292,86,72],5:[74,205,72,60,124]}[header.length];
    if (!widths || !items.length) throw Error('No members');
    const logo = new Image();
    logo.src = '/logo.png';
    await Promise.race([
      Promise.allSettled([logo.decode(),document.fonts?.ready]),
      new Promise(resolve => setTimeout(resolve,1500))
    ]);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width*scale);
    canvas.height = Math.round(height*scale);
    const ctx = canvas.getContext('2d',{alpha:false});
    ctx.scale(canvas.width/width,canvas.height/height);
    const font = (n,bold) => (bold?'700 ':'500 ') + n + 'px ' + fonts;
    function lines(value, max, n, bold) {
      ctx.font = font(n,bold);
      const result = [];
      let line = '';
      for (const word of String(value || '—').trim().split(/\s+/)) {
        const next = line ? line+' '+word : word;
        if (ctx.measureText(next).width <= max) {line = next;continue;}
        if (line) result.push(line);
        line = '';
        for (const ch of word) {
          if (line && ctx.measureText(line+ch).width > max) {result.push(line);line='';}
          line += ch;
        }
      }
      return result.concat(line);
    }
    function layout(values, heading=false) {
      const cells = values.map((value,i) => {
        const n = heading ? 10 : i===4 ? 8.7 : i===1 ? 10.7 : 10;
        return {n, text:lines(value,widths[i]-12,n,heading)};
      });
      return {cells, h:Math.max(heading?27:21, 8+13*Math.max(...cells.map(c=>c.text.length)))};
    }
    const headings = layout(header,true);
    const pages = [[]];
    const top = 102 + headings.h;
    let cursor = top;
    for (const item of items) {
      const row = layout(item);
      if (cursor + row.h > 793) {pages.push([]);cursor=top;}
      pages[pages.length-1].push(row);
      cursor += row.h;
    }
    const pdf = pdfWriter(pages.length);
    const fill = (x,y,w,h,color) => {ctx.fillStyle=color;ctx.fillRect(x,y,w,h)};
    function text(value,x,y,n,color,align,bold=false) {
      ctx.font = font(n,bold);
      ctx.direction = /[\u0600-\u06ff]/.test(value)?'rtl':'ltr';
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      ctx.fillStyle = color;
      ctx.fillText(value,x,y);
    }
    try {
      for (let i=0; i<pages.length; i++) {
        progress?.(i+1,pages.length);
        const layer = [];
        fill(0,0,width,height,'#fff');
        fill(30,22,535,3,green);
        fill(30,22,80,3,'#e9b51a');
        const showLogo = logo.complete && logo.naturalWidth>0;
        if (showLogo) ctx.drawImage(logo,30,37,43,43);
        text('UNEM ISCAE',showLogo?80:30,51,13,green,'left',true);
        text('قائمة المنتسبين',565,53,21,green,'right',true);
        text('الاتحاد الوطني لطلبة موريتانيا بالمعهد العالي للمحاسبة وإدارة المؤسسات',565,80,10,muted,'right');
        text('عدد المنتسبين  '+items.length,showLogo?80:30,73,10,muted,'left');
        function printRow(row,y,heading,odd) {
          fill(30,y,535,row.h,heading ? green : odd?'#f0f7f3':'#fff');
          let right=565;
          row.cells.forEach(({n,text:values},col)=>{
            const w=widths[col], start=right-w;
            const align = col===1 && !heading ? 'right':'center';
            const x = align==='center'?start+w/2:right-7;
            if(col)fill(right,y,0.55,row.h,heading?'#46866a':'#dce9e2');
            values.forEach((value,j)=>{
              const yc=y+row.h/2+(j-(values.length-1)/2)*13;
              text(value,x,yc,n,heading?'#fff':col===0?green:ink,align,heading);
              const left = x - ctx.measureText(value).width*(align==='center'?0.5:1);
              layer.push(searchable(value,left,yc+n*0.35,n));
            });
            right=start;
          });
          if(!heading)fill(30,y+row.h-0.4,535,0.4,'#dce9e2');
        }
        printRow(headings,102,true,false);
        let y=top;
        pages[i].forEach((row,k)=>{printRow(row,y,false,k%2);y+=row.h;});
        fill(30,804,535,0.8,'#b7d4c6');
        text('UNEM ISCAE',30,818,9,green,'left',true);
        text((i+1)+' / '+pages.length,565,818,10,muted,'right');
        const image=await new Promise((resolve,reject)=>{
          canvas.toBlob(blob=>blob?.type==='image/jpeg'?resolve(blob):reject(Error('PDF image failed')),'image/jpeg',0.93);
        });
        pdf.page(i,image,canvas,layer);
      }
      return pdf.finish();
    } finally {canvas.width=canvas.height=0;}
  };
})();
