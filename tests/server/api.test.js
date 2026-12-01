import assert from 'node:assert/strict';
import test from 'node:test';
import capabilitiesHandler from '../../netlify/functions/capabilities.mjs';
import youtubeMetadataHandler from '../../netlify/functions/youtube-metadata.mjs';
import {
  extractMusicalHintsFromText,
  parseYouTubeCaptions,
  validateYouTubeUrl,
} from '../../server/domain/ImportJob.js';
import { createAppServer, PROJECT_ROOT } from '../../server/main.js';

test('validateYouTubeUrl accepts official URLs and rejects invalid or non-YouTube URLs', () => {
  const ok1 = validateYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(ok1.valid, true);
  assert.equal(ok1.videoId, 'dQw4w9WgXcQ');

  const ok2 = validateYouTubeUrl('https://youtu.be/dQw4w9WgXcQ?t=12');
  assert.equal(ok2.valid, true);
  assert.equal(ok2.videoId, 'dQw4w9WgXcQ');

  const badHost = validateYouTubeUrl('https://evil.example.com/watch?v=dQw4w9WgXcQ');
  assert.equal(badHost.valid, false);

  const badScheme = validateYouTubeUrl('file:///etc/passwd');
  assert.equal(badScheme.valid, false);
});

test('extractMusicalHintsFromText detects key, scale, BPM, and meter from worship titles/descriptions', () => {
  const h1 = extractMusicalHintsFromText('Santo Pra Sempre | Tom: Bb | 72 BPM | 4/4');
  assert.equal(h1.key, 'Bb');
  assert.equal(h1.scale, 'major');
  assert.equal(h1.bpm, 72);
  assert.equal(h1.meter, '4/4');

  const h2 = extractMusicalHintsFromText('Meia Noite [Bm] - 98bpm 6/8');
  assert.equal(h2.key, 'B');
  assert.equal(h2.scale, 'minor');
  assert.equal(h2.bpm, 98);
  assert.equal(h2.meter, '6/8');
});

test('parseYouTubeCaptions parses both XML timedtext and JSON3 formats', () => {
  const xml = '<transcript><text start="1.5" dur="3.2">Santo &amp; Poderoso</text><text start="5.0" dur="2.0">Reina pra sempre</text></transcript>';
  const xmlParsed = parseYouTubeCaptions(xml, 'xml');
  assert.equal(xmlParsed.length, 2);
  assert.equal(xmlParsed[0].time, 1.5);
  assert.equal(xmlParsed[0].text, 'Santo & Poderoso');

  const json3 = JSON.stringify({
    events: [
      { tStartMs: 2500, dDurationMs: 3000, segs: [{ utf8: 'Te louvamos ' }, { utf8: 'Senhor' }] },
    ],
  });
  const jsonParsed = parseYouTubeCaptions(json3, 'json3');
  assert.equal(jsonParsed.length, 1);
  assert.equal(jsonParsed[0].time, 2.5);
  assert.equal(jsonParsed[0].text, 'Te louvamos Senhor');
});

test('HTTP server serves static frontend, capabilities, mocked YouTube metadata/audio, and blocks traversal', async () => {
  const mockScraper = {
    fetchMetadataAndLyrics: async (videoId) => ({
      videoId,
      title: 'Canção Teste (G) 72 BPM',
      author: 'Ministério',
      duration: 210,
      hints: { key: 'G', scale: 'major', bpm: 72, meter: '4/4' },
      timedLyrics: [{ time: 2, endTime: 6, text: 'Santo é o Senhor' }],
      audioAvailable: true,
    }),
    fetchAudioBytes: async () => ({
      buffer: new Uint8Array([1, 2, 3, 4]).buffer,
      mimeType: 'audio/mp4',
    }),
  };

  const server = createAppServer({ projectRoot: PROJECT_ROOT, youtubeScraper: mockScraper });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const base = `http://127.0.0.1:${address.port}`;

  try {
    const homeRes = await fetch(`${base}/`);
    assert.equal(homeRes.status, 200);
    const html = await homeRes.text();
    assert.ok(html.includes('Worship Live'));
    assert.ok(!html.includes('<style>'));

    const capsRes = await fetch(`${base}/api/capabilities`);
    assert.equal(capsRes.status, 200);
    const caps = await capsRes.json();
    assert.equal(caps.aiUsed, false);
    assert.equal(caps.youtubeReady, true);

    const metaRes = await fetch(`${base}/api/youtube/metadata`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }),
    });
    assert.equal(metaRes.status, 200);
    const meta = await metaRes.json();
    assert.equal(meta.videoId, 'dQw4w9WgXcQ');
    assert.equal(meta.timedLyrics.length, 1);

    const audioRes = await fetch(`${base}/api/youtube/audio?videoId=dQw4w9WgXcQ`);
    assert.equal(audioRes.status, 200);
    assert.equal((await audioRes.arrayBuffer()).byteLength, 4);

    const badUrlRes = await fetch(`${base}/api/youtube/metadata`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://example.com/bad' }),
    });
    assert.equal(badUrlRes.status, 400);

    const traversalRes = await fetch(`${base}/../package.json`);
    assert.equal(traversalRes.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Netlify functions handlers validate inputs and report zero-AI capabilities', async () => {
  const capRes = await capabilitiesHandler();
  assert.equal(capRes.status, 200);
  const capBody = await capRes.json();
  assert.equal(capBody.aiUsed, false);
  assert.equal(capBody.runtime, 'netlify-serverless');

  const badReq = new Request('http://localhost/.netlify/functions/youtube-metadata', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: 'https://evil.com/x' }),
  });
  const badRes = await youtubeMetadataHandler(badReq);
  assert.equal(badRes.status, 400);
});
