import assert from 'node:assert/strict';
import test from 'node:test';
import capabilitiesHandler from '../../netlify/functions/capabilities.mjs';
import youtubeMetadataHandler from '../../netlify/functions/youtube-metadata.mjs';
import {
  cleanYouTubeTrackQuery,
  distributePlainLyrics,
  extractLyricsFromDescription,
  extractMusicalHintsFromText,
  parseLrcLyrics,
  parseYouTubeCaptions,
  validateYouTubeUrl,
} from '../../server/domain/ImportJob.js';
import { YouTubeScraperService } from '../../server/infrastructure/YouTubeScraperService.js';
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

  const h3 = extractMusicalHintsFromText('Quem Mais é Digno | Tom de Sol');
  assert.equal(h3.key, 'G');
  assert.equal(h3.scale, 'major');

  const h4 = extractMusicalHintsFromText('Ministração em Ré menor');
  assert.equal(h4.key, 'D');
  assert.equal(h4.scale, 'minor');

  const h5 = extractMusicalHintsFromText('Tom: Fá#');
  assert.equal(h5.key, 'F#');
  assert.equal(h5.scale, 'major');
});

test('cleanYouTubeTrackQuery, parseLrcLyrics, distributePlainLyrics, and extractLyricsFromDescription work properly', () => {
  const cleaned = cleanYouTubeTrackQuery('Gabriela Rocha - Lugar Secreto (Ao Vivo) | Clipe Oficial', 'Gabriela Rocha - Topic');
  assert.equal(cleaned.artist, 'Gabriela Rocha');
  assert.equal(cleaned.track, 'Lugar Secreto');
  assert.equal(cleaned.query, 'Gabriela Rocha Lugar Secreto');

  const lrc = '[00:10.50] Tu és tudo\n[00:15.00] O meu lugar secreto';
  const lrcParsed = parseLrcLyrics(lrc, 200);
  assert.equal(lrcParsed.length, 2);
  assert.equal(lrcParsed[0].time, 10.5);
  assert.equal(lrcParsed[0].endTime, 15);
  assert.equal(lrcParsed[1].text, 'O meu lugar secreto');

  const plain = distributePlainLyrics('Linha um\nLinha dois\nLinha três', 120);
  assert.equal(plain.length, 3);
  assert.equal(plain[0].time, 0);
  assert.equal(plain[1].time, 40);

  const desc = 'Assista agora!\n\nLetra:\nVerso 1\nVerso 2\nRefrão 1\nRefrão 2\n\nInscreva-se no canal';
  const descLyrics = extractLyricsFromDescription(desc, 120);
  assert.equal(descLyrics.length, 4);
  assert.equal(descLyrics[0].text, 'Verso 1');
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

test('YouTubeScraperService resolves InnerTube audio + LRCLIB synced lyrics using matching User-Agent', async () => {
  const seenAudioHeaders = [];
  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    if (u.includes('/oembed')) {
      return new Response(JSON.stringify({ title: 'Lugar Secreto', author_name: 'Gabriela Rocha' }), { status: 200 });
    }
    if (u.includes('youtubei/v1/player')) {
      return new Response(JSON.stringify({
        playabilityStatus: { status: 'OK' },
        videoDetails: {
          title: 'Gabriela Rocha - Lugar Secreto (Ao Vivo)',
          author: 'Gabriela Rocha',
          lengthSeconds: '240',
          shortDescription: 'Tom: C | 68 BPM',
        },
        streamingData: {
          adaptiveFormats: [
            { mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 128000, contentLength: '2000000', url: 'https://cdn.example/audio.m4a' },
          ],
        },
      }), { status: 200 });
    }
    if (u.includes('lrclib.net/api/search')) {
      return new Response(JSON.stringify([
        { duration: 240, syncedLyrics: '[00:05.00] Tu és tudo que eu mais quero\n[00:12.00] O meu fôlego, Tu és' },
      ]), { status: 200 });
    }
    if (u === 'https://cdn.example/audio.m4a') {
      seenAudioHeaders.push(init.headers);
      return new Response(new Uint8Array([10, 20, 30, 40]), {
        status: 200,
        headers: { 'content-length': '4' },
      });
    }
    return new Response('', { status: 404 });
  };

  const scraper = new YouTubeScraperService({ fetchImpl: mockFetch });
  const meta = await scraper.fetchMetadataAndLyrics('testVideo1');
  assert.equal(meta.audioAvailable, true);
  assert.equal(meta.lyricsSource, 'lrclib-synced');
  assert.equal(meta.timedLyrics.length, 2);
  assert.equal(meta.hints.key, 'C');
  assert.equal(meta.hints.bpm, 68);

  const audio = await scraper.fetchAudioBytes('testVideo1');
  assert.equal(audio.buffer.byteLength, 4);
  assert.ok(seenAudioHeaders[0]['User-Agent'].includes('iOS'));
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
      lyricsSource: 'lrclib-synced',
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
    assert.ok(html.includes('loadExamples'));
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
