/**
 * Spielt Sounds über Web Audio. Absichtlich kein <audio>: Dessen Start beendet unter Windows je nach Treiber
 * den Grafikprozess von Chromium, und die Oberfläche müsste sich bei jedem Sound neu aufbauen.
 */
interface Voice { stopped: boolean; node?: AudioBufferSourceNode }
interface Output { context: AudioContext; active: number }

/** Kurze Klänge bleiben entpackt im Speicher und starten beim nächsten Mal ohne Verzögerung. */
const CACHE_SECONDS = 15;

export class SoundPlayer {
  private outputs = new Map<string, Promise<Output>>();
  private voices = new Map<string, Set<Voice>>();
  private cache = new Map<string, AudioBuffer>();
  constructor(private onChange: (playing: ReadonlySet<string>) => void) {}

  /** `onMissing` meldet ein fehlendes Ausgabegerät; der Sound läuft dann über das Standardgerät. */
  async play(id: string, volume: number, devices: string[], onMissing: () => void): Promise<void> {
    const set = this.voices.get(id) ?? new Set<Voice>();
    this.voices.set(id, set);
    const voices = devices.map((): Voice => ({ stopped: false }));
    for (const voice of voices) set.add(voice);
    this.changed();
    try {
      const outputs = await Promise.all(devices.map((device) => this.output(device).catch(() => { onMissing(); return this.output('default'); })));
      const buffer = this.cache.get(id) ?? await this.load(id, outputs[0]!.context);
      outputs.forEach((output, i) => {
        const voice = voices[i]!;
        if (voice.stopped) return;
        const { context } = output;
        const node = new AudioBufferSourceNode(context, { buffer });
        node.connect(new GainNode(context, { gain: volume })).connect(context.destination);
        voice.node = node;
        output.active++;
        node.onended = () => {
          set.delete(voice);
          // Ohne laufenden Sound das Gerät freigeben.
          if (--output.active === 0) void context.suspend();
          this.changed();
        };
        void context.resume();
        node.start();
      });
    } catch (error) {
      for (const voice of voices) set.delete(voice);
      this.changed();
      throw error;
    }
  }

  stop(id?: string): void {
    for (const [key, set] of this.voices) {
      if (id && key !== id) continue;
      for (const voice of set) { voice.stopped = true; voice.node?.stop(); }
      set.clear();
    }
    this.changed();
  }

  private async load(id: string, context: AudioContext): Promise<AudioBuffer> {
    const res = await fetch(`nf://sound/${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error('Die Sounddatei fehlt.');
    const buffer = await context.decodeAudioData(await res.arrayBuffer());
    if (buffer.duration <= CACHE_SECONDS) this.cache.set(id, buffer);
    return buffer;
  }

  private output(device: string): Promise<Output> {
    const known = this.outputs.get(device);
    if (known) return known;
    const created = (async (): Promise<Output> => {
      const context = new AudioContext({ latencyHint: 'interactive' });
      try {
        // TypeScript kennt setSinkId am AudioContext noch nicht überall.
        if (device !== 'default') await (context as AudioContext & { setSinkId(id: string): Promise<void> }).setSinkId(device);
      } catch (error) {
        void context.close();
        throw error;
      }
      return { context, active: 0 };
    })();
    this.outputs.set(device, created);
    // Ein Gerät kann später wieder angesteckt werden, darum Fehlschläge nicht merken.
    created.catch(() => this.outputs.delete(device));
    return created;
  }

  private changed(): void { this.onChange(new Set([...this.voices].filter(([, set]) => set.size).map(([id]) => id))); }
}
