import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { unzipSync, strFromU8 } from 'fflate';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { parse } from 'yaml';
import { restoreGeneratedFiles, renderGeneratedFiles } from '../backend/generated-files.mjs';
import { openWorkspace } from '../backend/storage.mjs';
import { FILE_FORMATS, fileRequest } from '../src/generated-file-contract.ts';

const document = '# Raport z Łodzi\n\nTo jest przykładowy dokument.\n- Wnioski i kolejne kroki';
const formats = {
  txt: { text: document }, md: { text: document }, docx: { text: document }, pdf: { text: document },
  pptx: { slides: [{title: 'Raport z Łodzi', bullets: ['Wnioski i kolejne kroki']}] },
  xlsx: { rows: [['Miasto','Suma','Tekst'], ['Łódź', 12, '=1+2']] },
  csv: { rows: [['Miasto','Suma','Tekst'], ['Łódź', -12, '=1+2'], ['Łowicz', 2, '  @text']] },
  json: { value: { name: 'Łódź', total: 12 } }, yaml: { value: { name: 'Łódź', total: 12 } },
  html: { text: '<!doctype html><title>Łódź</title>' }, css: { text: 'body { color: #633b91; }' },
  py: { text: 'print("Łódź")\n' }, js: { text: 'console.log("Łódź")\n' },
  ts: { text: 'const city: string = "Łódź"\n' }, sql: { text: "SELECT 'Łódź' AS city;\n" },
};

test('schema upgrades a schema 15 database without losing existing data', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'hi-files-migration-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const filename = join(directory, 'workspace.sqlite');
  const old = openWorkspace(filename);
  old.exec(`DROP TABLE place_replies; DROP TABLE place_usage; DROP TABLE calendar_replies; DROP TABLE calendar_proposals; DROP TABLE calendar_oauth; DROP TABLE calendar_connections; DROP TABLE ended_sessions; DROP TABLE risc_health; DROP TABLE risc_events; DROP TABLE google_protection; ALTER TABLE generated_images DROP COLUMN model; DROP TABLE push_deliveries; DROP TABLE push_devices; DROP TABLE notification_preferences; DROP TABLE service_announcements;
    DROP TABLE web_search_settings; DROP TABLE generated_files; PRAGMA user_version = 15;
    INSERT INTO web_search_limits(bucket, period, requests) VALUES ('workspace:month', '2026-12', 3);`);
  old.close();
  const updated = openWorkspace(filename);
  try {
    assert.equal(updated.prepare('PRAGMA user_version').get().user_version, 22);
    assert.equal(updated.prepare('SELECT requests FROM web_search_limits').get().requests, 3);
    assert.equal(updated.prepare('SELECT count(*) AS count FROM generated_files').get().count, 0);
    assert.equal(updated.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.equal(updated.prepare('PRAGMA foreign_key_check').get(), undefined);
  } finally { updated.close(); }
});

test('auto-detection requires an explicit file request or composer selection', () => {
  assert.deepEqual(fileRequest('Can you make me a PowerPoint about space?')?.formats, ['pptx']);
  assert.deepEqual(fileRequest('Create a .md and .py file about a simple program')?.formats, ['md', 'py']);
  assert.deepEqual(fileRequest('Create file (.docx): use the previous markdown file'), { formats: ['docx'], prompt: 'use the previous markdown file' });
  assert.deepEqual(fileRequest('Make a ZIP with two examples')?.formats, ['zip']);
  assert.deepEqual(fileRequest('Make me a document about astronomy')?.formats, ['docx']);
  assert.deepEqual(fileRequest('Export to PDF')?.formats, ['pdf']);
  assert.deepEqual(fileRequest('Make me a DOCX about astronomy')?.formats, ['docx']);
  assert.equal(fileRequest('Explain how to make a .pdf'), undefined);
  assert.equal(fileRequest('Write a Python script that reads existing stored.py files'), undefined);
  assert.equal(fileRequest('Write a PDF parser in Python'), undefined);
  assert.equal(fileRequest('Make an image of a PowerPoint slide'), undefined);
  assert.equal(fileRequest('What is a spreadsheet?'), undefined);
});

test('all advertised formats generate native files with editable text and accented characters', async (t) => {
  for (const format of FILE_FORMATS.filter((item) => item !== 'zip')) {
    await t.test(format, async () => {
      const recipe = { format, name: 'sample.' + format, ...formats[format] };
      const [file] = await renderGeneratedFiles(JSON.stringify({ files: [recipe] }), [format]);
      assert.equal(file.name, 'sample.' + format);
      assert.ok(file.size > 0);
      const bytes = file.bytes;
      if (format === 'docx') {
        const xml = strFromU8(unzipSync(bytes)['word/document.xml']);
        assert.match(xml, /Raport z Łodzi/u);
        assert.match(xml, /w:pStyle w:val="Heading1"/u);
      } else if (format === 'pptx') {
        const xml = strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']);
        assert.match(xml, /<a:t>Raport z Łodzi<\/a:t>/u);
        assert.match(xml, /<a:t>Wnioski i kolejne kroki<\/a:t>/u);
      } else if (format === 'xlsx') {
        const entries = unzipSync(bytes);
        const xml = strFromU8(entries['xl/worksheets/sheet1.xml']);
        assert.match(xml, /<v>12<\/v>/u);
        assert.doesNotMatch(xml, /<f[\s>]/u);
        assert.match(xml, /state="frozen"/u);
        assert.match(strFromU8(entries['xl/styles.xml']), /EBE1F6/u);
        const text = entries['xl/sharedStrings.xml'] ? strFromU8(entries['xl/sharedStrings.xml']) : xml;
        assert.match(text, /Łódź/u);
        assert.match(text, /=1\+2/u);
      } else if (format === 'pdf') {
        const loading = getDocument({ data: new Uint8Array(bytes), disableFontFace: true });
        const pdf = await loading.promise;
        try {
          assert.equal(pdf.numPages, 1);
          const page = await pdf.getPage(1);
          assert.match((await page.getTextContent()).items.map((item) => item.str).join(' '), /Raport z Łodzi/u);
        } finally { await loading.destroy(); }
      } else if (format === 'csv') {
        assert.match(bytes.toString(), /Łódź,-12,'=1\+2/u);
        assert.match(bytes.toString(), /Łowicz,2,'  @text/u);
      } else if (format === 'yaml') assert.deepEqual(parse(bytes.toString()), recipe.value);
      else if (format === 'json') assert.deepEqual(JSON.parse(bytes.toString()), recipe.value);
      else assert.equal(bytes.toString('utf8'), recipe.text);
    });
  }
});

test('archives contain normalised filenames, and restores rebuild validated recipes', async () => {
  const [word] = await renderGeneratedFiles(JSON.stringify({ files: [
    { name: 'File_Generation_Check.docx', format: 'docx', content: '# File Generation Check\n\n* Created by Habibi Intelligence.' },
  ] }), ['docx']);
  assert.match(strFromU8(unzipSync(word.bytes)['word/document.xml']), /Created by Habibi Intelligence/u);
  const [bundle] = await renderGeneratedFiles(JSON.stringify({ files: [
    { format: 'py', name: '../main.py', text: 'print(1)' },
    { format: 'py', name: 'main.py', text: 'print(2)' },
    { format: 'txt', name: 'README.txt', text: 'Sample archive' },
  ] }), ['zip']);
  assert.deepEqual(Object.keys(unzipSync(bundle.bytes)), ['main.py','main-2.py','README.txt']);
  const [restored] = await restoreGeneratedFiles([{ recipe: bundle.recipe }]);
  assert.deepEqual(unzipSync(restored.bytes), unzipSync(bundle.bytes));
  await assert.rejects(() => restoreGeneratedFiles([{ recipe: { format: 'exe', name: 'bad', text: 'test' } }]), /file_invalid/u);
  await assert.rejects(() => renderGeneratedFiles(JSON.stringify({ files: [
    { format: 'xlsx', name: 'formula', rows: [['head'], [{ formula: '1+1' }]] },
  ] }), ['xlsx']), /file_invalid/u);
  await assert.rejects(() => renderGeneratedFiles(JSON.stringify({ files: [{ format: 'md', name: 'a', text: 'example' }] }), ['md', 'pdf']), /file_invalid/u);
});
