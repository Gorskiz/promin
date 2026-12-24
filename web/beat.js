// Track bass transients on the controller. Only scalar readings leave this device.
export class BeatTracker {
  mean = 0
  peak = 0
  previous = 0
  hits = []
  tempo = 0
  beatAt = 0
  sample(time, bass) {
    const rise = bass - this.previous
    this.previous = bass
    this.mean += (bass - this.mean) * 0.08
    this.peak = Math.max(bass, this.peak * 0.98)
    if (time - this.beatAt > 2000 || time < this.beatAt) {
      this.hits.length = 0
      this.tempo = this.beatAt = 0
    }
    if (
      rise > Math.max(0.035, this.peak * 0.11) &&
      bass > this.mean * 1.12 &&
      (!this.hits.length || time - this.beatAt >= 275)
    ) {
      this.beatAt = time
      this.hits.push(time)
      if (this.hits.length > 11) this.hits.shift()
      if (this.hits.length >= 5) {
        const gaps = this.hits.slice(1).map((t, i) => t - this.hits[i])
        const median = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)]
        const consistent = gaps.filter((gap) => Math.abs(gap - median) < median * 0.2)
        const bpm = Math.round((60000 * consistent.length) / consistent.reduce((a, b) => a + b, 0))
        this.tempo =
          consistent.length >= Math.max(3, gaps.length * 0.6) && bpm >= 60 && bpm <= 200 ? bpm : 0
      }
    }
    const hit = this.hits.length ? Math.exp(-(time - this.beatAt) / 145) : 0
    const level = Math.min(1, hit + (Math.max(0, bass - 0.02) / Math.max(0.15, this.peak)) * 0.55)
    return { level, tempo: this.tempo, beatAt: this.beatAt }
  }
}

export async function microphone() {
  const context = new AudioContext()
  let stream
  const stop = () => {
    stream?.getTracks().forEach((track) => track.stop())
    if (context.state !== 'closed') context.close()
  }
  try {
    const resume = context.resume()
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    })
    await resume
    const analyser = context.createAnalyser()
    analyser.fftSize = 2048
    analyser.smoothingTimeConstant = 0.15
    context.createMediaStreamSource(stream).connect(analyser)
    const bins = new Uint8Array(analyser.frequencyBinCount)
    const low = Math.max(1, Math.ceil((32 * analyser.fftSize) / context.sampleRate))
    const high = Math.ceil((185 * analyser.fftSize) / context.sampleRate)
    const tracker = new BeatTracker()
    return {
      stop,
      stream,
      read(time) {
        analyser.getByteFrequencyData(bins)
        let sum = 0
        for (let i = low; i < high; i++) sum += bins[i]
        return tracker.sample(time, sum / ((high - low) * 255))
      },
    }
  } catch (e) {
    stop()
    throw e
  }
}
