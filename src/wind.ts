export interface WindConfig {
  /** Base lateral wind acceleration in m/s² (+X blows right, -X blows left) */
  baseX: number;
  /** Base depth wind acceleration in m/s² (-Z tailwind, +Z headwind) */
  baseZ?: number;
  /** Optional sinusoidal gust amplitude along X (m/s²) */
  gustAmpX?: number;
  /** Optional sinusoidal gust amplitude along Z (m/s²) */
  gustAmpZ?: number;
  /** Gust cycle duration in seconds */
  gustPeriodSec?: number;
}

export interface WindSample {
  x: number;
  z: number;
  speed: number;
  isGusting: boolean;
}

export const CALM_WIND: WindConfig = {
  baseX: 0,
  baseZ: 0,
};

export class WindSystem {
  private config: WindConfig = CALM_WIND;
  private elapsed = 0;
  private currentX = 0;
  private currentZ = 0;

  public setConfig(config?: WindConfig): void {
    this.config = config ?? CALM_WIND;
    this.elapsed = 0;
    this.currentX = this.config.baseX;
    this.currentZ = this.config.baseZ ?? 0;
  }

  public update(dt: number): WindSample {
    this.elapsed += dt;
    const period = Math.max(2, this.config.gustPeriodSec ?? 8);
    const phase = (this.elapsed / period) * Math.PI * 2;
    const gustX = (this.config.gustAmpX ?? 0) * Math.sin(phase);
    const gustZ = (this.config.gustAmpZ ?? 0) * Math.cos(phase * 0.75);

    this.currentX = this.config.baseX + gustX;
    this.currentZ = (this.config.baseZ ?? 0) + gustZ;

    return this.getSample();
  }

  public getSample(): WindSample {
    const speed = Math.hypot(this.currentX, this.currentZ);
    const isGusting =
      Math.abs(this.config.gustAmpX ?? 0) > 0.1 || Math.abs(this.config.gustAmpZ ?? 0) > 0.1;
    return {
      x: this.currentX,
      z: this.currentZ,
      speed,
      isGusting,
    };
  }
}
