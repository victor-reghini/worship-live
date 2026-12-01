# Worship Live

Ferramenta ultraleve de palco e ensaio para equipes de louvor, construída em **Clean Architecture**, **SOLID** e **Clean Code**, com **zero IA**, **zero dependências npm externas** e pronta para rodar no **plano gratuito do Netlify** (CDN estático + Netlify Functions).

## Por que é ultraleve

- **Zero IA / Python / ML**: sem Demucs, PyTorch, Whisper, NumPy, SciPy ou `yt-dlp`.
- **Zero dependências npm externas**: servidor local, funções serverless e build rodam exclusivamente com APIs nativas do Node.js 20+.
- **Mixer 6-Stems Zero-Copy em Tempo Real**: em vez de gerar 6 cópias WAV pesadas (~250 MB por música), armazena **apenas 1 buffer** no `IndexedDB` e separa os 6 instrumentos (`Voz`, `Bateria`, `Baixo`, `Guitarra / Violão`, `Teclado / Piano`, `Outros / Ambiente`) em tempo real na Web Audio API via matriz Mid/Side + filtros `BiquadFilterNode` paralelos.
- **Análise musical DSP rápida no navegador**: estima **tom**, **escala**, **BPM**, **compasso**, **acordes** (incluindo baixos invertidos como `D/F#`) e **notas tocadas** usando sinal decimado + FFT 2048 pontos.
- **Loop de UI sob demanda**: 0% de uso de CPU quando Click e Stems estão parados.

## Funcionalidades

- **Click & Pad ao vivo**: metrônomo lookahead (5 timbres, Normal ×1 / Dobrado ×2, Tap Tempo, `4/4`, `3/4`, `2/4`, `6/8`, `12/8`), Pad contínuo (Atmosférico, Orgânico, Clássico), modo Repertório (drag-and-drop / `Alt + Setas`, export/import JSON), modo Espontâneo, roteamento L/R independente e Wake Lock.
- **Importação pelo YouTube (Serverless)**: busca título, pistas musicais, legendas temporizadas e stream de áudio leve (<= 5,5 MB). Caso o YouTube bloqueie o stream em IP de nuvem, importa letra e dados e permite anexar o arquivo MP3/WAV/M4A localmente com 1 clique para alinhar os acordes e liberar os 6 stems.
- **Importação por Arquivo Local (100% Offline)**: analisa MP3, WAV, M4A, OGG ou FLAC diretamente no navegador e ativa o mixer 6-stems e a cifra instantaneamente.
- **Mixer Multitrack**: faders `0%` a `150%`, Mute (`M`), Solo (`S`), VU meters, seek, loop e roteamento Estéreo ou isolado no canal do Pad.
- **Cifra & Notas Detectadas**: destaque sincronizado com o tempo da faixa, notas do acorde atual, transposição (`-1` / `+1` semitom com aplicação ao Pad), edição manual, alinhamento de letra colada e exportação `.txt`.

## Deploy no Plano Gratuito do Netlify

O projeto já inclui [netlify.toml](netlify.toml), [scripts/build.js](scripts/build.js) e as funções em `netlify/functions/`:

- **Build command**: `npm run build`
- **Publish directory**: `dist`
- **Functions directory**: `netlify/functions`

Basta conectar o repositório no Netlify ou rodar `netlify deploy --prod`.

## Execução Local e Testes

```bash
# Gerar build estático leve em dist/
npm run build

# Iniciar servidor local (http://127.0.0.1:3000)
npm start

# Rodar todos os testes automatizados
npm test
```
