/**
 * Stateless HTTP client compatible with both Netlify Functions and local Node dev server.
 */
export class YouTubeBackendClient {
  constructor(baseUrl = '') {
    this.baseUrl = baseUrl;
  }

  async getCapabilities() {
    if (window.location.protocol === 'file:') {
      return {
        backendOnline: false,
        youtubeReady: false,
        aiUsed: false,
        reason: 'Aplicação aberta via file://. Use a aba "Arquivo local (Offline)" ou publique no Netlify / execute "npm start".',
      };
    }

    try {
      const res = await fetch(`${this.baseUrl}/api/capabilities`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return { backendOnline: true, ...data };
    } catch {
      return {
        backendOnline: false,
        youtubeReady: false,
        aiUsed: false,
        reason: 'Endpoint /api/capabilities indisponível. Use "Arquivo local (Offline)" ou execute "npm start".',
      };
    }
  }

  async fetchMetadata(url) {
    const res = await fetch(`${this.baseUrl}/api/youtube/metadata`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Falha ao ler vídeo do YouTube (${res.status})`);
    }
    return data;
  }

  async fetchAudioArrayBuffer(videoId) {
    const res = await fetch(
      `${this.baseUrl}/api/youtube/audio?videoId=${encodeURIComponent(videoId)}`,
      { cache: 'no-store' }
    );
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const err = new Error(errData.error || `Áudio direto indisponível (${res.status})`);
      err.code = errData.code || 'AUDIO_UNAVAILABLE_SERVERLESS';
      throw err;
    }
    return res.arrayBuffer();
  }
}
