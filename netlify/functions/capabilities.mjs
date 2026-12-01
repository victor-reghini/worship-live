export default async () => {
  return Response.json({
    backendOnline: true,
    runtime: 'netlify-serverless',
    youtubeReady: true,
    aiUsed: false,
    maxAudioBytes: 5_500_000,
    stemEngine: 'realtime-webaudio-dsp',
  });
};
