import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const accent = '633B91';
const ink = '21162B';

function documentLines(text) {
  return text.split(/\r?\n/u).map((line) => {
    const heading = /^(#{1,3})\s+(.+)$/u.exec(line);
    if (heading) return { text: heading[2], heading: heading[1].length };
    if (/^[-*]\s/u.test(line)) return { text: line.slice(2), bullet: true };
    return { text: line };
  });
}

function csvCell(value) {
  if (value === null) return '';
  let text = String(value);
  if (typeof value === 'string' && (/^[\s\uFEFF]*[=+@-]/u.test(text) || /^[\t\r\n]/u.test(text))) text = "'" + text;
  return /[",\r\n]/u.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

export async function renderFile(file) {
  const { format, text, rows, slides, value } = file;
  if (format === 'docx') {
    const { Document, HeadingLevel, Packer, Paragraph } = await import('docx');
    const headings = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3];
    const children = documentLines(text).map((line) => new Paragraph({
      text: line.text,
      ...(line.heading && { heading: headings[line.heading - 1] }),
      ...(line.bullet && { bullet: { level: 0 } }),
    }));
    return Packer.toBuffer(new Document({ sections: [{ children }] }));
  }
  if (format === 'pdf') {
    const { default: PDFDocument } = await import('pdfkit');
    const font = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf');
    const bold = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf');
    const pdf = new PDFDocument({ size: 'A4', margin: 55 });
    return new Promise((resolve, reject) => {
      const chunks = [];
      pdf.on('data', (chunk) => chunks.push(chunk));
      pdf.once('end', () => resolve(Buffer.concat(chunks)));
      pdf.once('error', reject);
      for (const line of documentLines(text)) {
        pdf.font(line.heading ? bold : font).fontSize(line.heading ? 21 - line.heading * 2 : 11)
          .fillColor(line.heading ? '#' + accent : '#' + ink)
          .text((line.bullet ? '•  ' : '') + line.text, { lineGap: 3 });
      }
      pdf.end();
    });
  }
  if (format === 'pptx') {
    const { default: PptxGenJS } = await import('pptxgenjs');
    const deck = new PptxGenJS();
    deck.layout = 'LAYOUT_WIDE';
    for (const { title, bullets } of slides) {
      const slide = deck.addSlide();
      slide.background = { color: 'FAF7FD' };
      slide.addText(title, { x: 0.75, y: 0.6, w: 11.8, h: 1.3, fontFace: 'Arial', fontSize: 32, bold: true, color: accent, margin: 0 });
      for (const [index, bullet] of bullets.entries()) {
        slide.addText(bullet, { x: 0.91, y: 2.02 + index * 0.98, w: 11.5, h: 0.9, fontFace: 'Arial',
          fontSize: 21, color: ink, valign: 'mid', bullet: { indent: 23 }, margin: 0 });
      }
    }
    return Buffer.from(await deck.write({ outputType: 'nodebuffer', compression: true }));
  }
  if (format === 'xlsx') {
    const { default: writeExcelFile } = await import('write-excel-file/node');
    const cells = rows.map((row, index) => row.map((value) => ({
      value, ...(index === 0 && { fontWeight: 'bold', textColor: '#' + ink, backgroundColor: '#EBE1F6' }),
    })));
    const columns = rows[0].map((_, column) => ({
      width: Math.max(12, Math.min(42, 4 + Math.max(...rows.map((row) => String(row[column] ?? '').length)))),
    }));
    return Buffer.from(await writeExcelFile(cells, { columns, stickyRowsCount: 1, sheet: 'Data' }).toBuffer());
  }
  if (format === 'csv') return Buffer.from(rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n');
  if (format === 'json') return Buffer.from(JSON.stringify(value, null, 2) + '\n');
  if (format === 'yaml') {
    const { stringify } = await import('yaml');
    return Buffer.from(stringify(value));
  }
  return Buffer.from(text, 'utf8');
}
