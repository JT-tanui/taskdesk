import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WIDGET_CSP, commentsText, embedAspect, fileName, isPage, readWidgetMsg, widgetDoc, widgetVersions } from './widget.ts';

const t = { ink: '#111', muted: '#555', line: '#ddd', surface: '#fff', soft: '#eee', accent: '#46a', add: '#0a0', del: '#a00', font: 'Inter', dark: false };

test('the frame blocks the network and carries the theme and the bridge', () => {
  const doc = widgetDoc('<b>Hi</b>', 'w1', t);
  assert.ok(doc.includes(WIDGET_CSP));
  assert.match(WIDGET_CSP, /default-src 'none'/);
  assert.ok(!/connect-src/.test(WIDGET_CSP));
  // The only hosts: Google Fonts (styles and font files), nothing for scripts, images or fetch.
  assert.deepEqual([...WIDGET_CSP.matchAll(/https:\/\/[^ ;]+/g)].map((m) => m[0]).sort(), ['https://fonts.googleapis.com', 'https://fonts.gstatic.com']);
  assert.match(WIDGET_CSP, /script-src 'unsafe-inline';/);
  assert.ok(doc.includes('--ink:#111'));
  assert.ok(doc.includes('"w1"'));
  assert.ok(doc.endsWith('<body><b>Hi</b></body></html>'));
  // The CSP meta comes before the agent's HTML.
  assert.ok(doc.indexOf('Content-Security-Policy') < doc.indexOf('<b>Hi</b>'));
});

test('messages: only the frame id, height capped, prompt trimmed', () => {
  assert.equal(readWidgetMsg({ taskdeskWidget: 'other', height: 300 }, 'w1'), null);
  assert.deepEqual(readWidgetMsg({ taskdeskWidget: 'w1', height: 5000 }, 'w1'), { height: 640 });
  assert.deepEqual(readWidgetMsg({ taskdeskWidget: 'w1', height: 3 }, 'w1'), { height: 40 });
  assert.deepEqual(readWidgetMsg({ taskdeskWidget: 'w1', prompt: '  Explain this  ' }, 'w1'), { prompt: 'Explain this' });
  assert.equal(readWidgetMsg({ taskdeskWidget: 'w1', prompt: '   ' }, 'w1'), null);
  assert.equal(readWidgetMsg('x', 'w1'), null);
});

test('a whole page keeps its own styles, gets the CSP first, and shows in a fixed shape', () => {
  const page = '<!doctype html><html lang="de"><head><meta name="taskdesk-embed-aspect" content="4:3"><style>body{color:red}</style></head><body><h1>Entwürfe</h1></body></html>';
  assert.equal(isPage(page), true);
  assert.equal(isPage('<div>Hi</div>'), false);
  assert.equal(isPage('<!-- x -->\n<html><body>x</body></html>'), true);
  const doc = widgetDoc(page, 'w2', t);
  assert.ok(doc.indexOf('Content-Security-Policy') < doc.indexOf('body{color:red}'));
  assert.ok(!doc.includes('padding:16px'));
  assert.ok(doc.includes('"w2"'));
  assert.equal(embedAspect(page), '4:3');
  assert.equal(embedAspect(page, '1:1'), '1:1');
  assert.equal(embedAspect('<html><body></body></html>'), '16:9');
  assert.equal(embedAspect('<html><head><meta name="conductor-embed-aspect" content="2:1"></head></html>'), '2:1');
  assert.equal(embedAspect('<html><head><meta name="taskdesk-embed-aspect" content="3:7"></head></html>'), '16:9');
  assert.equal(embedAspect('<b>small</b>'), null);
  // A page without <head> still gets the CSP before its content.
  const bare = widgetDoc('<html><body><p>x</p></body></html>', 'w3', t);
  assert.ok(bare.indexOf('Content-Security-Policy') < bare.indexOf('<p>x</p>'));
  // <header> must never match <head>: CSP lands inside <head>...</head>, not inside <header>.
  const withHeader = widgetDoc('<!doctype html><html><body><header>Hi</header></body></html>', 'w4', t);
  assert.match(withHeader, /<html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"[\s\S]*<\/head><body><header>Hi<\/header><\/body><\/html>$/);
  assert.ok(withHeader.includes('<header>Hi</header>'));
});

test('a <head>, <html> or doctype inside an HTML comment is text: the CSP goes into the real head', () => {
  const csp = (doc: string) => doc.indexOf('Content-Security-Policy');
  const comment = (doc: string, at: number) => doc.lastIndexOf('<!--', at) > doc.lastIndexOf('-->', at);
  for (const page of [
    '<!doctype html><!-- <head> --><html><head></head><body><img src="https://example.com/x"></body></html>',
    '<!-- <head> -->\n<html><head><title>x</title></head><body><p>x</p></body></html>',
    '<!doctype html><html><!-- moved the <head> below --><head><style>p{}</style></head><body><p>x</p></body></html>',
    '<!doctype html><!-- <html><head> --><html><body><p>x</p></body></html>',
    '<!-- <!doctype html> --><!doctype html><body><p>x</p></body>',
  ]) {
    const doc = widgetDoc(page, 'w5', t);
    assert.ok(csp(doc) > 0 && !comment(doc, csp(doc)), `the CSP is outside every comment: ${doc.slice(0, 160)}`);
    assert.ok(csp(doc) < doc.indexOf('<body'), 'and before the page');
  }
  // The comment itself is kept as it was.
  assert.ok(widgetDoc('<!-- <head> --><html><head></head></html>', 'w6', t).startsWith('<!-- <head> --><html><head><meta charset="utf-8">'));
  // A comment that is never closed hides the rest of the page in the browser too: its <head> is not used.
  const open = widgetDoc('<html><!-- <head> <body>x</body></html>', 'w7', t);
  assert.ok(open.startsWith('<html><head><meta charset="utf-8">'));
});

test('comments: a picked element from the frame, and the text for the reply box', () => {
  assert.deepEqual(readWidgetMsg({ taskdeskWidget: 'w1', picked: { n: 2, label: 'button "OK"', x: 10, y: 20 } }, 'w1'), { picked: { n: 2, label: 'button "OK"', x: 10, y: 20 } });
  assert.equal(readWidgetMsg({ taskdeskWidget: 'w1', picked: { n: 'x', label: 'a', x: 1, y: 1 } }, 'w1'), null);
  assert.equal(readWidgetMsg({ taskdeskWidget: 'w2', picked: { n: 1, label: 'a', x: 1, y: 1 } }, 'w1'), null);
  assert.equal(commentsText('Entwürfe', []), '');
  assert.equal(commentsText('Entwürfe', [{ n: 1, label: 'div "Retry payment"', text: ' make it amber ' }, { n: 2, label: 'button "OK"', text: '  ' }]), 'Comments on "Entwürfe":\n1. div "Retry payment": make it amber');
  assert.equal(fileName('Felix-Hinweis (nur Admins): vier Entwürfe'), 'felix-hinweis-nur-admins-vier-entwurfe.html');
  assert.equal(fileName('***'), 'visual.html');
});

test('versions: the widgets with the same title, oldest first, without rewound ones', () => {
  const ev = (id: string, at: number, title: string, extra: Record<string, unknown> = {}) => ({ id, at, kind: 'activity', act: 'widget', title, html: `<b>${id}</b>`, ...extra });
  const events = [ev('a', 1, 'Designs'), { id: 'm', at: 2, kind: 'assistant' }, ev('b', 3, 'Other'), ev('c', 4, 'Designs', { aspect: '4:3' }), ev('d', 5, 'Designs', { hidden: 'rewound' })];
  assert.deepEqual(widgetVersions(events, 'Designs').map((v) => v.id), ['a', 'c']);
  assert.equal(widgetVersions(events, 'Designs')[1].aspect, '4:3');
});
