const DOCS = 'https://docs.googleapis.com/v1/documents/';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets/';
const SLIDES = 'https://slides.googleapis.com/v1/presentations/';

function docContent(elements = []) {
  return elements.map(({ paragraph, table, tableOfContents }) => {
    if (paragraph) return (paragraph.elements ?? []).map((item) => item.textRun?.content ?? '').join('');
    if (table) return (table.tableRows ?? []).map((row) =>
      (row.tableCells ?? []).map((cell) => docContent(cell.content).trim()).join(' | ')).join('\n') + '\n';
    return tableOfContents ? docContent(tableOfContents.content) : '';
  }).join('');
}

export async function documentSources(get, id, title) {
  const doc = await get(DOCS + id, { includeTabsContent: 'true' });
  if (!doc) return null;
  function walk(tabs) {
    return tabs.flatMap(({ tabProperties, documentTab, childTabs }) => {
      const sections = [documentTab?.body, ...Object.values(documentTab?.footnotes ?? {})];
      const text = sections.map((section) => docContent(section?.content)).join('\n').trim();
      const url = 'https://docs.google.com/document/d/' + id + '/edit?tab=' + encodeURIComponent(tabProperties.tabId);
      return [
        ...(text ? [{ title: title + ' — ' + tabProperties.title, url, text }] : []),
        ...walk(childTabs ?? []),
      ];
    });
  }
  return walk(doc.tabs ?? []);
}

function columnName(index) {
  const letter = String.fromCharCode(65 + ((index - 1) % 26));
  return index > 26 ? columnName(Math.floor((index - 1) / 26)) + letter : letter;
}

export async function spreadsheetSources(get, id, title) {
  const endpoint = SHEETS + id;
  const sheet = await get(endpoint, {
    fields: 'sheets(properties(sheetId,title,sheetType,gridProperties(rowCount,columnCount)))',
  });
  if (!sheet) return null;
  const tabs = (sheet.sheets ?? []).map(({ properties }) => properties)
    .filter(({ gridProperties }) => gridProperties?.rowCount > 0 && gridProperties?.columnCount > 0);
  const sources = [];
  for (let start = 0; start < tabs.length; start += 8) {
    const batch = tabs.slice(start, start + 8);
    const params = new URLSearchParams({ valueRenderOption: 'FORMATTED_VALUE', majorDimension: 'ROWS' });
    for (const tab of batch) {
      const lastColumn = columnName(Math.min(52, tab.gridProperties.columnCount));
      params.append('ranges', "'" + tab.title.replaceAll("'", "''") + "'!A1:" + lastColumn + Math.min(1000, tab.gridProperties.rowCount));
    }
    const data = await get(endpoint + '/values:batchGet', params);
    if (!data) return null;
    for (const [index, tab] of batch.entries()) {
      const rows = (data.valueRanges?.[index]?.values ?? []).map((row) => row.map((value) => String(value ?? '')));
      if (!rows.length) continue;
      sources.push({
        title: title + ' — ' + tab.title,
        url: 'https://docs.google.com/spreadsheets/d/' + id + '/edit#gid=' + tab.sheetId,
        rows,
      });
    }
  }
  return sources;
}

const slideText = (text) => (text?.textElements ?? []).map((run) => run.textRun?.content ?? '').join('').trim();

function pageText(elements = []) {
  return elements.flatMap((element) => [
    slideText(element.shape?.text),
    ...(element.table?.tableRows ?? []).map((row) => (row.tableCells ?? []).map((cell) => slideText(cell.text)).join(' | ')),
    ...pageText(element.elementGroup?.children),
    element.wordArt?.renderedText ?? '',
    element.title ?? '',
    element.description ?? '',
  ]).filter(Boolean);
}

export async function presentationSources(get, id, title) {
  const deck = await get(SLIDES + id, { fields: 'slides(objectId,pageElements,slideProperties(notesPage))' });
  if (!deck) return null;
  return (deck.slides ?? []).flatMap((slide, index) => {
    const notes = slide.slideProperties?.notesPage;
    const speakerNotes = slideText(notes?.pageElements?.find((element) => element.objectId === notes.notesProperties?.speakerNotesObjectId)?.shape?.text);
    const lines = pageText(slide.pageElements);
    if (speakerNotes) lines.push('Speaker notes: ' + speakerNotes);
    if (!lines.length) return [];
    return [{
      title: title + ' — slide ' + (index + 1),
      url: 'https://docs.google.com/presentation/d/' + id + '/edit#slide=id.' + encodeURIComponent(slide.objectId),
      text: lines.join('\n'),
    }];
  });
}
