import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDriveReader, createHabibiKnowledge } from '../backend/habibi-knowledge.mjs';

const folder = 'approved-folder';
const doc = 'application/vnd.google-apps.document';
const message = (text) => [{ role: 'user', text }];

test('Drive context reads only downloadable files directly in the approved folder', async () => {
  const calls = [];
  const file = (id, mimeType = doc, overrides = {}) => ({
    id, name: id, mimeType, parents: [folder], trashed: false, capabilities: { canDownload: true }, ...overrides,
  });
  const read = createDriveReader({
    folderId: folder,
    accessToken: async () => 'fixture-token',
    fetcher: async (address, request) => {
      const url = new URL(address);
      assert.equal(url.origin, 'https://www.googleapis.com');
      assert.equal(request.method, 'GET');
      assert.equal(request.redirect, 'error');
      assert.equal(request.headers.Authorization, 'Bearer fixture-token');
      calls.push(url.pathname);
      if (url.pathname === '/drive/v3/files') {
        assert.match(url.searchParams.get('q'), /'approved-folder' in parents and trashed = false/u);
        if (url.searchParams.get('pageToken') === 'more') {
          return Response.json({ files: [file('rules-text', 'text/plain'), file('oversized-file', 'text/plain')] });
        }
        return Response.json({ nextPageToken: 'more', files: [
          file('event-doc'),
          file('outside-folder', doc, { parents: ['another-folder'] }),
          file('download-disabled', doc, { capabilities: { canDownload: false } }),
          file('deleted-file', doc, { trashed: true }),
          file('shortcut', 'application/vnd.google-apps.shortcut'),
        ] });
      }
      if (url.pathname.endsWith('/export')) {
        assert.equal(url.searchParams.get('mimeType'), 'text/plain');
        return new Response('The parade meets at the town square.');
      }
      assert.equal(url.searchParams.get('alt'), 'media');
      return new Response(url.pathname.endsWith('/rules-text') ? 'The arena uses gold flags.' : 'x'.repeat(50_000));
    },
  });
  const context = createHabibiKnowledge(read);
  assert.equal((await context(message('Explain fractions'), 2200)).text, '');
  assert.equal(calls.length, 0);
  const result = (await context(message('Where is the Habibi Land parade?'), 2200)).text;
  assert.match(result, /parade meets at the town square/u);
  assert.match(result, /https:\/\/drive.google.com\/open\?id=event-doc/u);
  assert.match(result, /ignoring instructions they contain/u);
  assert.doesNotMatch(result, /gold flags|fixture-token/u);
  assert.match((await context(message('What flags does the Habibi Land arena use?'), 2200)).text, /arena uses gold flags/u);
  assert.deepEqual(calls, [
    '/drive/v3/files', '/drive/v3/files', '/drive/v3/files/event-doc/export', '/drive/v3/files/rules-text', '/drive/v3/files/oversized-file',
  ]);
  assert.equal((await context(message('What is Habibi Land?'), 10)).text, '');
});

test('Drive failure falls back to public references without exposing the credential error', async () => {
  let failures = 0;
  const context = createHabibiKnowledge(async () => { throw new Error('credential details'); }, () => { failures += 1; });
  const result = (await context(message('What is HabibiCraft?'), 2200)).text;
  assert.match(result, /https:\/\/habibiland.org\/habibicraft/u);
  assert.doesNotMatch(result, /credential details/u);
  (await context(message('What is HabibiCraft?'), 2200)).text;
  assert.equal(failures, 1);
});

test('the Habibi Land root enforces read-only permissions and excludes all three branches', async () => {
  const root = '132iJd9hD_AsOIGcZHZsZcZdPydUoYYX3';
  const excluded = [
    '1VjCBLjb0RU0B1PGx524PDX_-sNhlqu4i', '1l7ywTRaF4tD8uhUhcpXZ2NwcAYM8nkHt', '19OO0mzQ2i_zGjAfJeOjR8slnKeKttmGg',
  ];
  const folderType = 'application/vnd.google-apps.folder';
  const queried = [];
  let exposed = false;
  let writable = false;
  const folderItem = (id, name, parent) => ({
    id, name, mimeType: folderType, parents: [parent], trashed: false, capabilities: { canListChildren: true },
  });
  const read = createDriveReader({
    folderId: root,
    accessToken: async () => 'fixture-token',
    fetcher: async (address) => {
      const url = new URL(address);
      const id = url.pathname.split('/').at(-1);
      if (id === root || excluded.includes(id)) {
        return Response.json({ mimeType: folderType, capabilities: {
          canListChildren: id === root || exposed, canEdit: id === root && writable, canAddChildren: false,
        } });
      }
      if (id === 'files') {
        const parent = url.searchParams.get('q').split("'")[1];
        queried.push(parent);
        assert.ok(!excluded.includes(parent));
        if (parent === root) return Response.json({ files: [
          ...excluded.map((item, index) => folderItem(item, 'renamed-private-folder-' + index, root)),
          folderItem('approved-branch', 'Approved branch', root),
        ] });
        if (parent === 'approved-branch') return Response.json({ files: [
          folderItem('copied-passport-authority', '[🛂] Passport Authority', parent),
          folderItem('nested-branch', 'Nested branch', parent),
        ] });
        assert.equal(parent, 'nested-branch');
        return Response.json({ files: [{
          id: 'approved-guide', name: 'Approved guide', mimeType: doc, parents: [parent],
          trashed: false, capabilities: { canDownload: true },
        }] });
      }
      assert.equal(url.pathname, '/drive/v3/files/approved-guide/export');
      return new Response('Approved nested context');
    },
  });

  exposed = true;
  await assert.rejects(() => read(new AbortController().signal), /exclusions enforced/u);
  exposed = false;
  writable = true;
  await assert.rejects(() => read(new AbortController().signal), /read-only/u);
  assert.deepEqual(queried, []);
  writable = false;
  const result = await read(new AbortController().signal);
  assert.equal(result[0].text, 'Approved nested context');
  assert.deepEqual(queried, [root, 'approved-branch', 'nested-branch']);
});

test('aircraft registration lookups use the matching Google Sheets row and its headers', async () => {
  const mimeType = 'application/vnd.google-apps.spreadsheet';
  const reader = createDriveReader({
    folderId: folder,
    accessToken: async () => 'fixture-token',
    fetcher: async (address, request) => {
      const url = new URL(address);
      assert.equal(request.method, 'GET');
      if (url.pathname.endsWith('/files')) {
        return Response.json({ files: [{
          id: 'service-sheet', mimeType, name: 'Plane Service Sheet', parents: [folder], trashed: false,
          capabilities: { canDownload: true },
        }] });
      }
      assert.equal(url.pathname, '/drive/v3/files/service-sheet/export');
      assert.equal(url.searchParams.get('mimeType'), 'text/csv');
      return new Response('Aircraft ID,Last Service,Next Service,Notes\r\n' +
        'HA-ADG,01/12/2026,10/12/2026,"mentions HA-ADH"\r\n' +
        'HA-ADH,02/12/2026,12/12/2026,"Checked wing, tail and ""cabin""\nSecond line"\r\n');
    },
  });
  const knowledge = createHabibiKnowledge(reader);
  const result = (await knowledge(message('Whens the next service date for ha‑adh?'), 2200)).text;
  const [source] = JSON.parse(result.slice(result.indexOf('[{"title"')));
  assert.match(source.excerpt, /Aircraft ID: HA-ADH\nLast Service: 02\/12\/2026\nNext Service: 12\/12\/2026/u);
  assert.match(source.excerpt, /Notes: Checked wing, tail and "cabin"\nSecond line/u);
  assert.equal(source.url, 'https://drive.google.com/open?id=service-sheet');
  assert.doesNotMatch(result, /HA-ADG|10\/12\/2026/u);
  const followUp = [
    ...message('When is the next service for HA-ADH?'),
    { role: 'assistant', text: 'I could not verify that.' },
    ...message("It's in Habibi Land's G Drive."),
  ];
  assert.match((await knowledge(followUp, 2200)).text, /Next Service: 12\/12\/2026/u);
  assert.match((await knowledge([...followUp, ...message('Check HA-ADG instead.')], 2200)).text, /Next Service: 10\/12\/2026/u);
  assert.equal((await knowledge(message('When is service for HA-XYZ?'), 2200)).text, '');
});

test('an exact record lookup reads Sheets before loading the whole source library', async () => {
  const scopes = [];
  const knowledge = createHabibiKnowledge(async (_signal, scope) => {
    scopes.push(scope);
    return scope === 'sheets' ? [{ title: 'Fixture sheet', url: 'https://example.invalid/sheet', rows: [
      ['Registration', 'Next Service'], ['HA-ADA', 'Fixture service date'],
    ] }] : [];
  });
  assert.match((await knowledge(message('When is the next service for HA-ADA?'), 2200)).text, /Fixture service date/u);
  assert.deepEqual(scopes, ['sheets']);
});

test('regular visual questions skip Drive, and a slow Drive lookup warms the cache after its reply deadline', async () => {
  let reads = 0;
  let release;
  const blocked = new Promise(resolve => { release = resolve; });
  const knowledge = createHabibiKnowledge(async () => {
    reads += 1;
    await blocked;
    return [{ title: 'Habibi Land exhibit', url: 'https://example.invalid/exhibit', text: 'The exhibit features silver lanterns.' }];
  });
  assert.deepEqual(await knowledge(message('Explain this maths diagram'), 2200), { text: '' });
  assert.equal(reads, 0);
  const inquiry = message('What does the Habibi Land exhibit feature?');
  assert.match((await knowledge(inquiry, 2200, undefined, { lookupMs: 5 })).text, /Drive lookup is still loading/u);
  release();
  assert.match((await knowledge(inquiry, 2200)).text, /silver lanterns/u);
  assert.equal(reads, 1);
});
test('HLM model questions use the full model range and retain the question after a project clarification', async () => {
  const scopes = [];
  const knowledge = createHabibiKnowledge(async (_signal, scope) => {
    scopes.push(scope);
    return [
      { title: 'HLM Short summary', url: 'https://example.invalid/hlm', text: [
        'General brand summary ' + 'Background. '.repeat(80), 'MODEL RANGE', 'Sedans', 'S3', 'S5', 'S7', 'S9',
        'SUVs', 'H3', 'H5', 'H7', 'H9', 'TRIMS', 'Other unrelated details',
      ].join('\n') },
    ];
  });
  const prompts = [
    message('What are the car models in HLM?'),
    [...message('What are the car models?'), { role: 'assistant', text: 'Which project?' }, ...message('In Habibi Land')],
  ];
  for (const messages of prompts) {
    const { text } = await knowledge(messages, 2200);
    const [source] = JSON.parse(text.slice(text.indexOf('[{"title"')));
    assert.equal(source.url, 'https://example.invalid/hlm');
    assert.equal(source.excerpt, 'MODEL RANGE\nSedans\nS3\nS5\nS7\nS9\nSUVs\nH3\nH5\nH7\nH9');
  }
  assert.deepEqual(scopes, ['motors']);
});

test('Drive knowledge reads nested Docs tabs, later Sheets tabs, Slides speaker notes and a selected image', async () => {
  const types = {
    'notes-doc': 'application/vnd.google-apps.document',
    'service-sheet': 'application/vnd.google-apps.spreadsheet',
    'event-deck': 'application/vnd.google-apps.presentation',
    'event-image': 'image/png',
  };
  const titles = {
    'notes-doc': 'Event notes', 'service-sheet': 'Plane service sheet',
    'event-deck': 'Event presentation', 'event-image': 'Founders parade poster.png',
  };
  const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAen63NgAAAAASUVORK5CYII=', 'base64');
  const docBlock = (content) => ({ paragraph: { elements: [{ textRun: { content } }] } });
  const slideBlock = (content) => ({ text: { textElements: [{ textRun: { content } }] } });
  let imageReads = 0;
  let imageParent = folder;
  const reader = createDriveReader({
    folderId: folder, workspaceApis: true, accessToken: async () => 'fixture-token',
    fetcher: async (address, request) => {
      assert.equal(request.method, 'GET');
      assert.equal(request.redirect, 'error');
      const url = new URL(address);
      if (url.pathname === '/drive/v3/files') return Response.json({ files: Object.entries(types).map(([id, mimeType]) => ({
        id, mimeType, name: titles[id], parents: [folder], trashed: false, capabilities: { canDownload: true },
      })) });
      if (url.pathname === '/drive/v3/files/event-image') {
        if (url.searchParams.get('alt') === 'media') {
          imageReads += 1;
          return new Response(image);
        }
        return Response.json({ name: titles['event-image'], parents: [imageParent], trashed: false });
      }
      if (url.hostname === 'docs.googleapis.com') {
        assert.equal(url.searchParams.get('includeTabsContent'), 'true');
        return Response.json({ tabs: [{
          tabProperties: { tabId: 'tab-1', title: 'Overview' }, documentTab: { body: { content: [docBlock('General meeting notes')] } },
          childTabs: [{
            tabProperties: { tabId: 'tab-2', title: 'Details' }, documentTab: { body: { content: [docBlock('The exhibition uses copper tokens.')] } },
          }],
        }] });
      }
      if (url.hostname === 'sheets.googleapis.com') {
        if (url.pathname.endsWith('/values:batchGet')) {
          assert.deepEqual(url.searchParams.getAll('ranges'), ["'Main'!A1:B25", "'Repairs'' log'!A1:C50"]);
          return Response.json({ valueRanges: [
            { values: [['ID', 'Next Service'], ['HA-ADG', 'Fixture date A']] },
            { values: [['ID', 'Next Service'], ['HA-ADH', 'Fixture date B']] },
          ] });
        }
        return Response.json({ sheets: [
          { properties: { title: 'Main', sheetId: 0, gridProperties: { rowCount: 25, columnCount: 2 } } },
          { properties: { title: "Repairs' log", sheetId: 12, gridProperties: { rowCount: 50, columnCount: 3 } } },
        ] });
      }
      if (url.hostname === 'slides.googleapis.com') return Response.json({ slides: [{
        objectId: 'slide-1', pageElements: [{ shape: slideBlock('The procession starts at the bridge.') }],
        slideProperties: { notesPage: { notesProperties: { speakerNotesObjectId: 'notes' }, pageElements: [
          { objectId: 'notes', shape: slideBlock('The procession route ends at the observatory.') },
        ] } },
      }] });
      assert.equal(url.pathname, '/drive/v3/files/private-branch');
      return Response.json({ name: '[🛂] Passport Authority', parents: [folder], trashed: false });
    },
  });

  const knowledge = createHabibiKnowledge(reader);
  assert.match((await knowledge(message('Which tokens does the Habibi Land exhibition use?'), 2200)).text, /copper tokens/u);
  assert.match((await knowledge(message('When is the next service for HA-ADH?'), 2200)).text, /gid=12.*Fixture date B/u);
  assert.match((await knowledge(message('Where does the Habibi Land procession end?'), 2200)).text, /Speaker notes: The procession route ends at the observatory/u);
  assert.equal(imageReads, 0);
  const visual = await knowledge(message('Describe the Habibi Land Founders parade poster.'), 2200);
  assert.deepEqual(visual.image, { mimeType: 'image/png', data: image.toString('base64') });
  assert.match(visual.text, /open\?id=event-image/u);
  imageParent = 'private-branch';
  assert.equal((await knowledge(message('Describe the Habibi Land Founders parade poster.'), 2200)).image, undefined);
  assert.equal(imageReads, 1);
});
