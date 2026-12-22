// Transforma áudio (Float32Array, 16 kHz, -1 a 1) nas características que cada modelo espera.

const TAXA = 16000;
const PASSO = 160;
const JANELA = 400;
const N_FFT = 512;
const N_FREQ = N_FFT / 2 + 1;

const cosTab = new Float64Array(N_FFT / 2);
const senTab = new Float64Array(N_FFT / 2);
for (let i = 0; i < N_FFT / 2; i++) {
  cosTab[i] = Math.cos((2 * Math.PI * i) / N_FFT);
  senTab[i] = Math.sin((2 * Math.PI * i) / N_FFT);
}

/** FFT radix-2 no próprio vetor. */
function fft(re, im) {
  for (let i = 1, j = 0; i < N_FFT; i++) {
    let bit = N_FFT >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let tam = 2; tam <= N_FFT; tam <<= 1) {
    const meio = tam >> 1;
    const salto = N_FFT / tam;
    for (let i = 0; i < N_FFT; i += tam) {
      for (let k = 0; k < meio; k++) {
        const c = cosTab[k * salto];
        const s = -senTab[k * salto];
        const a = i + k;
        const b = a + meio;
        const xr = re[b] * c - im[b] * s;
        const xi = re[b] * s + im[b] * c;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
}

/** Triângulos mel: para cada faixa, a primeira frequência e os pesos seguintes. */
function filtros(nMels, fMin, fMax, paraMel, deMel, { areaUnitaria, emMel }) {
  const mMin = paraMel(fMin);
  const mMax = paraMel(fMax);
  const pontos = Array.from({ length: nMels + 2 }, (_, i) => mMin + ((mMax - mMin) * i) / (nMels + 1));
  const hz = pontos.map(deMel);
  const lista = [];
  for (let m = 0; m < nMels; m++) {
    const [a, b, c] = emMel ? pontos.slice(m, m + 3) : hz.slice(m, m + 3);
    let inicio = -1;
    const pesos = [];
    for (let k = 0; k < N_FREQ; k++) {
      const f = (k * TAXA) / N_FFT;
      const x = emMel ? paraMel(f) : f;
      const w = Math.min((x - a) / (b - a), (c - x) / (c - b));
      if (w <= 0) {
        if (inicio >= 0) break;
        continue;
      }
      if (inicio < 0) inicio = k;
      pesos.push(areaUnitaria ? (w * 2) / (hz[m + 2] - hz[m]) : w);
    }
    lista.push({ inicio: Math.max(inicio, 0), pesos });
  }
  return lista;
}

const slaney = (f) => (f < 1000 ? (3 * f) / 200 : 15 + (Math.log(f / 1000) * 27) / Math.log(6.4));
const slaneyInv = (m) => (m < 15 ? (200 * m) / 3 : 1000 * Math.exp((Math.log(6.4) * (m - 15)) / 27));
const kaldi = (f) => 1127 * Math.log(1 + f / 700);
const kaldiInv = (m) => 700 * (Math.exp(m / 1127) - 1);

const MEL_NEMO = filtros(128, 0, 8000, slaney, slaneyInv, { areaUnitaria: true, emMel: false });
const MEL_KALDI = filtros(80, 20, 8000, kaldi, kaldiInv, { areaUnitaria: false, emMel: true });

const hann = Float64Array.from({ length: JANELA }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (JANELA - 1)));
const hamming = Float64Array.from({ length: JANELA }, (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (JANELA - 1)));

function energiaMel(re, im, banco, m) {
  const { inicio, pesos } = banco[m];
  let s = 0;
  for (let i = 0; i < pesos.length; i++) {
    const k = inicio + i;
    s += pesos[i] * (re[k] * re[k] + im[k] * im[k]);
  }
  return s;
}

/** Características do Parakeet: [128, quadros], normalizadas por faixa. */
export function melNemo(audio) {
  const n = audio.length;
  const quadros = Math.floor(n / PASSO);
  const saida = new Float32Array(128 * quadros);
  const re = new Float64Array(N_FFT);
  const im = new Float64Array(N_FFT);
  const desvio = (N_FFT - JANELA) / 2 - N_FFT / 2;
  const enfase = (i) => (i < 0 || i >= n ? 0 : i === 0 ? audio[0] : audio[i] - 0.97 * audio[i - 1]);
  for (let t = 0; t < quadros; t++) {
    re.fill(0);
    im.fill(0);
    const base = t * PASSO + desvio;
    for (let i = 0; i < JANELA; i++) re[i] = enfase(base + i) * hann[i];
    fft(re, im);
    for (let m = 0; m < 128; m++) saida[m * quadros + t] = Math.log(energiaMel(re, im, MEL_NEMO, m) + 2 ** -24);
  }
  for (let m = 0; m < 128; m++) {
    const linha = saida.subarray(m * quadros, (m + 1) * quadros);
    let media = 0;
    for (const x of linha) media += x;
    media /= quadros;
    let varia = 0;
    for (const x of linha) varia += (x - media) ** 2;
    const dp = Math.sqrt(varia / Math.max(quadros - 1, 1)) + 1e-5;
    for (let t = 0; t < quadros; t++) linha[t] = (linha[t] - media) / dp;
  }
  return { dados: saida, quadros };
}

/** Características do WeSpeaker: [quadros, 80], com a média de cada faixa removida. */
export function fbankVoz(audio) {
  const quadros = Math.max(0, Math.floor((audio.length - JANELA) / PASSO) + 1);
  const saida = new Float32Array(quadros * 80);
  const re = new Float64Array(N_FFT);
  const im = new Float64Array(N_FFT);
  const x = new Float64Array(JANELA);
  for (let t = 0; t < quadros; t++) {
    let media = 0;
    for (let i = 0; i < JANELA; i++) {
      x[i] = audio[t * PASSO + i] * 32768;
      media += x[i];
    }
    media /= JANELA;
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < JANELA; i++) re[i] = (x[i] - media - 0.97 * (x[Math.max(i - 1, 0)] - media)) * hamming[i];
    fft(re, im);
    for (let m = 0; m < 80; m++) saida[t * 80 + m] = Math.log(Math.max(energiaMel(re, im, MEL_KALDI, m), 1.1920929e-7));
  }
  for (let m = 0; m < 80; m++) {
    let media = 0;
    for (let t = 0; t < quadros; t++) media += saida[t * 80 + m];
    media /= quadros;
    for (let t = 0; t < quadros; t++) saida[t * 80 + m] -= media;
  }
  return { dados: saida, quadros };
}
