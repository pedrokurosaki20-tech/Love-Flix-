export type VideoChannelId = 1 | 2 | 3;

export type VideoResolutionOption =
  | 'auto'
  | 'original'
  | '1080p'
  | '720p'
  | '480p'
  | '360p';

export type PerformanceMode = 'balanced' | 'quality';

export type CompareMode = 'enhanced' | 'split' | 'original';

export interface VideoQualitySettingsState {
  resolution: VideoResolutionOption;
  enhancementEnabled: boolean;
  upscalingEnabled: boolean;
  sharpeningLevel: number; // 0..100
  contrastLevel: number; // 0..100
  denoiseEnabled: boolean;
  performanceMode: PerformanceMode;
  compareMode: CompareMode;
}

export interface PlayerHtmlOptions {
  channel?: VideoChannelId;
}
