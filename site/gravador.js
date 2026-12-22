// Microfone + motor de voz. O áudio começa a ser guardado na hora, mesmo que os modelos ainda estejam baixando.
const TAXA = 16000;

export class Gravador {
  /** avisos: { preparando(fracao), pronto(), semPreparo(msg), fala(f, acertos), perdido(inicio), revisao(pessoas), ritmo(r), tempo(segundos), semMicrofone() } */
  constructor(avisos) {
    this.avisos = avisos;
    this.pronto = false;
    this.preparando = false;
    this.espera = [];
    this.segundos = 0;
    this.gravando = false;
    document.addEventListener('visibilitychange', () => { if (this.gravando && document.visibilityState === 'visible') this.#manterTela(); });
  }

  preparar() {
    if (this.pronto || this.preparando) return;
    this.preparando = true;
    navigator.storage?.persist?.();
    this.avisos.preparando(0);
    this.trabalhador?.terminate();
    this.trabalhador = new Worker(new URL('./motor/trabalhador.js', import.meta.url), { type: 'module' });
    this.trabalhador.onmessage = ({ data }) => this.#receber(data);
    this.trabalhador.onerror = (e) => {
      if (this.pronto) this.avisos.perdido(this.segundos);
      else this.#receber({ tipo: 'sem-preparo', mensagem: e.message || 'o motor de voz não abriu' });
    };
    this.trabalhador.postMessage({ tipo: 'carregar' });
  }

  #receber(data) {
    if (data.tipo === 'progresso') this.avisos.preparando(data.fracao);
    else if (data.tipo === 'pronto') {
      document.body.dataset.threads = data.threads;
      this.pronto = true;
      this.preparando = false;
      this.avisos.pronto();
      for (const m of this.espera.splice(0)) this.#mandar(m);
    } else if (data.tipo === 'sem-preparo') {
      this.preparando = false;
      this.avisos.semPreparo(data.mensagem);
    } else if (data.tipo === 'fala') this.avisos.fala(data.fala, data.acertos);
    else if (data.tipo === 'perdido') this.avisos.perdido(data.inicio);
    else if (data.tipo === 'erro') this.avisos.perdido(this.segundos);
    else if (data.tipo === 'revisao') this.avisos.revisao(data.pessoas);
    else if (data.tipo === 'ritmo') this.avisos.ritmo(data);
  }

  #mandar(m) {
    if (!this.pronto) this.espera.push(m);
    else this.trabalhador.postMessage(m, m.amostras ? [m.amostras.buffer] : []);
  }

  #audio(amostras) {
    this.segundos += amostras.length / TAXA;
    this.#mandar({ tipo: 'audio', amostras });
    this.avisos.tempo(this.segundos);
  }

  #comecar() {
    this.segundos = 0;
    this.espera = [];
    this.#mandar({ tipo: 'comecar' });
    this.preparar();
  }

  async comMicrofone() {
    const fluxo = await navigator.mediaDevices.getUserMedia({
      // Os filtros do navegador são feitos para chamada e apagam quem fala longe do microfone.
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true },
    });
    const contexto = new AudioContext({ sampleRate: TAXA });
    try {
      await contexto.audioWorklet.addModule(new URL('./motor/microfone.js', import.meta.url));
    } catch (e) {
      fluxo.getTracks().forEach((t) => t.stop());
      throw e;
    }
    const no = new AudioWorkletNode(contexto, 'microfone', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
    no.port.onmessage = ({ data }) => { if (this.gravando) this.#audio(data); };
    contexto.createMediaStreamSource(fluxo).connect(no);
    fluxo.getAudioTracks()[0].addEventListener('ended', () => { if (this.captura) this.avisos.semMicrofone(); });
    this.captura = { fluxo, contexto };
    this.#comecar();
    this.gravando = true;
    this.#manterTela();
  }

  /** Lê o arquivo antes de criar a nota; devolve a função que começa a transcrever. */
  async comArquivo(arquivo) {
    const som = await new OfflineAudioContext(1, 1, TAXA).decodeAudioData(await arquivo.arrayBuffer());
    const mono = new Float32Array(som.length);
    for (let c = 0; c < som.numberOfChannels; c++) som.getChannelData(c).forEach((x, i) => { mono[i] += x / som.numberOfChannels; });
    return () => {
      this.#comecar();
      for (let i = 0; i < mono.length; i += TAXA) this.#audio(mono.slice(i, i + TAXA));
      this.encerrar();
    };
  }

  pausar() {
    this.gravando = false;
    this.#mandar({ tipo: 'pausar' });
  }

  retomar() { this.gravando = true; }

  #soltarMicrofone() {
    this.gravando = false;
    const c = this.captura;
    this.captura = null;
    c?.fluxo.getTracks().forEach((t) => t.stop());
    c?.contexto.close();
    this.trava?.release();
    this.trava = null;
  }

  encerrar() {
    this.#soltarMicrofone();
    this.#mandar({ tipo: 'encerrar' });
  }

  /** Desiste da gravação que acabou de começar. */
  cancelar() {
    this.#soltarMicrofone();
    this.espera = [];
  }

  async #manterTela() {
    this.trava = await navigator.wakeLock?.request('screen').catch(() => null);
  }
}
