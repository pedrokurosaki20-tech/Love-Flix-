import React, { useMemo, useState } from 'react';

export type EmojiAnimationKind =
  | 'kiss'
  | 'heartbeat'
  | 'broken_heart'
  | 'laugh'
  | 'rofl'
  | 'cry'
  | 'plead'
  | 'fire'
  | 'shock'
  | 'mindblown'
  | 'rage'
  | 'clap'
  | 'party'
  | 'wave'
  | 'thumbsup'
  | 'thumbsdown'
  | 'wink'
  | 'cool'
  | 'cold'
  | 'hot'
  | 'nausea'
  | 'sleep'
  | 'think'
  | 'eyes'
  | 'skull'
  | 'ghost'
  | 'popcorn'
  | 'clapper'
  | 'sparkle'
  | 'spring';

export type EmojiParticleTheme =
  | 'hearts'
  | 'tears_laugh'
  | 'tears_cry'
  | 'embers'
  | 'confetti'
  | 'zzz'
  | 'sparkles'
  | 'none';

export interface EmojiAnimSpec {
  kind: EmojiAnimationKind;
  particles: EmojiParticleTheme;
  animationStyle: string;
}

const ANIMATION_STYLE_BY_KIND: Record<EmojiAnimationKind, string> = {
  kiss: 'lf-emoji-kiss 2.2s cubic-bezier(0.22, 1, 0.36, 1) infinite',
  heartbeat: 'lf-emoji-heartbeat 1.8s ease-in-out infinite',
  broken_heart: 'lf-emoji-broken-heart 2.4s ease-in-out infinite',
  laugh: 'lf-emoji-laugh 1.9s ease-in-out infinite',
  rofl: 'lf-emoji-rofl 1.8s ease-in-out infinite',
  cry: 'lf-emoji-cry 2.1s ease-in-out infinite',
  plead: 'lf-emoji-cry 2.5s ease-in-out infinite',
  fire: 'lf-emoji-fire 1.5s ease-in-out infinite',
  shock: 'lf-emoji-shock 2.0s ease-in-out infinite',
  mindblown: 'lf-emoji-mindblown 2.1s cubic-bezier(0.22, 1, 0.36, 1) infinite',
  rage: 'lf-emoji-rage 1.6s ease-in-out infinite',
  clap: 'lf-emoji-clap 1.7s ease-in-out infinite',
  party: 'lf-emoji-party 2.0s ease-in-out infinite',
  wave: 'lf-emoji-wave 1.9s ease-in-out infinite',
  thumbsup: 'lf-emoji-thumbsup 2.0s ease-in-out infinite',
  thumbsdown: 'lf-emoji-thumbsdown 2.1s ease-in-out infinite',
  wink: 'lf-emoji-wink 2.2s ease-in-out infinite',
  cool: 'lf-emoji-cool 2.4s ease-in-out infinite',
  cold: 'lf-emoji-cold 1.6s linear infinite',
  hot: 'lf-emoji-hot 1.8s ease-in-out infinite',
  nausea: 'lf-emoji-nausea 2.2s ease-in-out infinite',
  sleep: 'lf-emoji-sleep 2.8s ease-in-out infinite',
  think: 'lf-emoji-think 2.4s ease-in-out infinite',
  eyes: 'lf-emoji-eyes 2.2s ease-in-out infinite',
  skull: 'lf-emoji-skull 2.1s ease-in-out infinite',
  ghost: 'lf-emoji-ghost 2.5s ease-in-out infinite',
  popcorn: 'lf-emoji-popcorn 1.9s ease-in-out infinite',
  clapper: 'lf-emoji-clapper 2.2s ease-in-out infinite',
  sparkle: 'lf-emoji-sparkle 2.0s ease-in-out infinite',
  spring: 'lf-emoji-spring 2.3s ease-in-out infinite',
};

function stripEmojiVariationSelectors(raw: string): string {
  return raw.replace(/\uFE0F|\uFE0E/g, '');
}

const EXACT_EMOJI_SPEC: Record<string, { kind: EmojiAnimationKind; particles?: EmojiParticleTheme }> = {
  // Beijos & Carinho
  '😘': { kind: 'kiss', particles: 'hearts' },
  '😗': { kind: 'kiss', particles: 'hearts' },
  '😙': { kind: 'kiss', particles: 'hearts' },
  '😚': { kind: 'kiss', particles: 'hearts' },
  '💋': { kind: 'kiss', particles: 'hearts' },
  '😍': { kind: 'heartbeat', particles: 'hearts' },
  '🥰': { kind: 'heartbeat', particles: 'hearts' },
  '😻': { kind: 'heartbeat', particles: 'hearts' },
  '🫶': { kind: 'heartbeat', particles: 'hearts' },
  '🤗': { kind: 'heartbeat', particles: 'hearts' },
  '❤': { kind: 'heartbeat', particles: 'hearts' },
  '❤️': { kind: 'heartbeat', particles: 'hearts' },
  '🩷': { kind: 'heartbeat', particles: 'hearts' },
  '🧡': { kind: 'heartbeat', particles: 'hearts' },
  '💛': { kind: 'heartbeat', particles: 'hearts' },
  '💚': { kind: 'heartbeat', particles: 'hearts' },
  '💙': { kind: 'heartbeat', particles: 'hearts' },
  '💜': { kind: 'heartbeat', particles: 'hearts' },
  '🖤': { kind: 'heartbeat', particles: 'hearts' },
  '🤍': { kind: 'heartbeat', particles: 'hearts' },
  '🤎': { kind: 'heartbeat', particles: 'hearts' },
  '💖': { kind: 'heartbeat', particles: 'hearts' },
  '💗': { kind: 'heartbeat', particles: 'hearts' },
  '💓': { kind: 'heartbeat', particles: 'hearts' },
  '💞': { kind: 'heartbeat', particles: 'hearts' },
  '💕': { kind: 'heartbeat', particles: 'hearts' },
  '💘': { kind: 'heartbeat', particles: 'hearts' },
  '💝': { kind: 'heartbeat', particles: 'hearts' },
  '❤️‍🔥': { kind: 'fire', particles: 'hearts' },
  '💔': { kind: 'broken_heart', particles: 'none' },

  // Risadas & Alegria
  '😂': { kind: 'laugh', particles: 'tears_laugh' },
  '😹': { kind: 'laugh', particles: 'tears_laugh' },
  '🤣': { kind: 'rofl', particles: 'tears_laugh' },
  '😆': { kind: 'laugh', particles: 'none' },
  '😄': { kind: 'laugh', particles: 'none' },
  '😁': { kind: 'laugh', particles: 'none' },
  '😃': { kind: 'laugh', particles: 'none' },
  '😀': { kind: 'laugh', particles: 'none' },
  '🤭': { kind: 'laugh', particles: 'none' },
  '😊': { kind: 'wink', particles: 'hearts' },
  '😇': { kind: 'sparkle', particles: 'sparkles' },

  // Choro & Emoção
  '😭': { kind: 'cry', particles: 'tears_cry' },
  '😢': { kind: 'cry', particles: 'tears_cry' },
  '😿': { kind: 'cry', particles: 'tears_cry' },
  '😥': { kind: 'cry', particles: 'tears_cry' },
  '😓': { kind: 'cry', particles: 'tears_cry' },
  '🥺': { kind: 'plead', particles: 'tears_cry' },
  '🥹': { kind: 'plead', particles: 'sparkles' },
  '😞': { kind: 'cry', particles: 'none' },
  '😔': { kind: 'cry', particles: 'none' },
  '😟': { kind: 'cry', particles: 'none' },

  // Fogo & Explosão
  '🔥': { kind: 'fire', particles: 'embers' },
  '🌶': { kind: 'fire', particles: 'embers' },
  '💥': { kind: 'mindblown', particles: 'sparkles' },
  '⚡': { kind: 'shock', particles: 'sparkles' },

  // Choque, Susto & Explosão Mental
  '😱': { kind: 'shock', particles: 'none' },
  '😨': { kind: 'shock', particles: 'none' },
  '😰': { kind: 'shock', particles: 'none' },
  '🙀': { kind: 'shock', particles: 'none' },
  '😳': { kind: 'shock', particles: 'none' },
  '😮': { kind: 'shock', particles: 'none' },
  '😲': { kind: 'shock', particles: 'none' },
  '😦': { kind: 'shock', particles: 'none' },
  '😧': { kind: 'shock', particles: 'none' },
  '🫢': { kind: 'shock', particles: 'none' },
  '🫣': { kind: 'shock', particles: 'none' },
  '🤯': { kind: 'mindblown', particles: 'confetti' },

  // Raiva & Frustração
  '😡': { kind: 'rage', particles: 'embers' },
  '🤬': { kind: 'rage', particles: 'embers' },
  '😠': { kind: 'rage', particles: 'none' },
  '😤': { kind: 'rage', particles: 'none' },
  '👿': { kind: 'rage', particles: 'embers' },
  '😈': { kind: 'wink', particles: 'embers' },
  '💢': { kind: 'rage', particles: 'none' },

  // Aplausos, Festa & Brilho
  '👏': { kind: 'clap', particles: 'sparkles' },
  '🙌': { kind: 'party', particles: 'confetti' },
  '🥳': { kind: 'party', particles: 'confetti' },
  '🎉': { kind: 'party', particles: 'confetti' },
  '🎊': { kind: 'party', particles: 'confetti' },
  '🍾': { kind: 'party', particles: 'confetti' },
  '🥂': { kind: 'clap', particles: 'sparkles' },
  '🤩': { kind: 'sparkle', particles: 'sparkles' },
  '✨': { kind: 'sparkle', particles: 'sparkles' },
  '⭐': { kind: 'sparkle', particles: 'sparkles' },
  '🌟': { kind: 'sparkle', particles: 'sparkles' },
  '💫': { kind: 'sparkle', particles: 'sparkles' },
  '👑': { kind: 'sparkle', particles: 'sparkles' },

  // Mãos & Gestos
  '👋': { kind: 'wave', particles: 'none' },
  '👍': { kind: 'thumbsup', particles: 'sparkles' },
  '👎': { kind: 'thumbsdown', particles: 'none' },
  '🙏': { kind: 'plead', particles: 'sparkles' },
  '🤝': { kind: 'clap', particles: 'none' },
  '💪': { kind: 'thumbsup', particles: 'embers' },
  '🫡': { kind: 'cool', particles: 'none' },
  '✌': { kind: 'wave', particles: 'sparkles' },
  '🤞': { kind: 'wink', particles: 'sparkles' },
  '👌': { kind: 'thumbsup', particles: 'none' },
  '🤙': { kind: 'wave', particles: 'none' },

  // Atitude, Clima & Expressões
  '😉': { kind: 'wink', particles: 'sparkles' },
  '😏': { kind: 'wink', particles: 'none' },
  '😜': { kind: 'rofl', particles: 'sparkles' },
  '😝': { kind: 'laugh', particles: 'none' },
  '😛': { kind: 'wink', particles: 'none' },
  '🤪': { kind: 'rofl', particles: 'confetti' },
  '😎': { kind: 'cool', particles: 'sparkles' },
  '🥶': { kind: 'cold', particles: 'none' },
  '🥵': { kind: 'hot', particles: 'embers' },
  '🤢': { kind: 'nausea', particles: 'none' },
  '🤮': { kind: 'nausea', particles: 'none' },
  '😴': { kind: 'sleep', particles: 'zzz' },
  '😪': { kind: 'sleep', particles: 'zzz' },
  '💤': { kind: 'sleep', particles: 'zzz' },
  '🤔': { kind: 'think', particles: 'none' },
  '🧐': { kind: 'think', particles: 'sparkles' },
  '🤨': { kind: 'think', particles: 'none' },
  '👀': { kind: 'eyes', particles: 'none' },
  '🙄': { kind: 'eyes', particles: 'none' },
  '💀': { kind: 'skull', particles: 'none' },
  '☠': { kind: 'skull', particles: 'none' },
  '👻': { kind: 'ghost', particles: 'none' },
  '👽': { kind: 'ghost', particles: 'sparkles' },

  // Cinema & Pipoca
  '🍿': { kind: 'popcorn', particles: 'confetti' },
  '🎬': { kind: 'clapper', particles: 'sparkles' },
  '🎥': { kind: 'clapper', particles: 'none' },
  '🎞': { kind: 'clapper', particles: 'none' },
  '🎵': { kind: 'party', particles: 'sparkles' },
  '🎶': { kind: 'party', particles: 'sparkles' },
};

export function resolveEmojiAnimation(rawEmoji: string): EmojiAnimSpec {
  const cleaned = stripEmojiVariationSelectors(rawEmoji);
  const direct =
    EXACT_EMOJI_SPEC[rawEmoji] ||
    EXACT_EMOJI_SPEC[cleaned] ||
    EXACT_EMOJI_SPEC[rawEmoji.replace(/[\u{1F3FB}-\u{1F3FF}]/gu, '')] ||
    EXACT_EMOJI_SPEC[cleaned.replace(/[\u{1F3FB}-\u{1F3FF}]/gu, '')];

  if (direct) {
    return {
      kind: direct.kind,
      particles: direct.particles || 'none',
      animationStyle: ANIMATION_STYLE_BY_KIND[direct.kind],
    };
  }

  // Fallback semântico universal por faixa Unicode para qualquer outro emoji digitado
  const cp = rawEmoji.codePointAt(0) || 0;
  if (cp >= 0x1f600 && cp <= 0x1f64f) {
    // Emoticons gerais
    if (cp >= 0x1f620 && cp <= 0x1f62d) {
      return {
        kind: 'cry',
        particles: 'none',
        animationStyle: ANIMATION_STYLE_BY_KIND.cry,
      };
    }
    return {
      kind: 'wink',
      particles: 'none',
      animationStyle: ANIMATION_STYLE_BY_KIND.wink,
    };
  }
  if (cp >= 0x1f900 && cp <= 0x1f9ff) {
    return {
      kind: 'think',
      particles: 'none',
      animationStyle: ANIMATION_STYLE_BY_KIND.think,
    };
  }
  if (cp >= 0x1f493 && cp <= 0x1f49f) {
    return {
      kind: 'heartbeat',
      particles: 'hearts',
      animationStyle: ANIMATION_STYLE_BY_KIND.heartbeat,
    };
  }

  return {
    kind: 'spring',
    particles: 'none',
    animationStyle: ANIMATION_STYLE_BY_KIND.spring,
  };
}

export interface ChatToken {
  type: 'text' | 'emoji';
  value: string;
}

const EMOJI_CHAR_TEST_RE = /\p{Extended_Pictographic}/u;
const EMOJI_TOKEN_FALLBACK_RE =
  /(\p{Extended_Pictographic}(?:\uFE0F|\uFE0E|\u200D\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}])*(?:\uFE0F|\uFE0E)?)/gu;

function getSegmenter(): Intl.Segmenter | null {
  try {
    const IntlObj = Intl as unknown as { Segmenter?: typeof Intl.Segmenter };
    if (typeof IntlObj?.Segmenter === 'function') {
      return new IntlObj.Segmenter('pt', { granularity: 'grapheme' });
    }
  } catch {
    // fallback regex
  }
  return null;
}

const sharedSegmenter = getSegmenter();

function isEmojiGrapheme(segment: string): boolean {
  if (!segment) return false;
  if (/[0-9#*]\uFE0F?\u20E3/.test(segment)) return true;
  if (/[\u{1F1E6}-\u{1F1FF}]{2}/u.test(segment)) return true;
  return EMOJI_CHAR_TEST_RE.test(segment);
}

export function tokenizeChatText(text: string): ChatToken[] {
  if (!text) return [];
  if (sharedSegmenter) {
    const tokens: ChatToken[] = [];
    let textBuffer = '';
    for (const { segment } of sharedSegmenter.segment(text)) {
      if (isEmojiGrapheme(segment)) {
        if (textBuffer) {
          tokens.push({ type: 'text', value: textBuffer });
          textBuffer = '';
        }
        tokens.push({ type: 'emoji', value: segment });
      } else {
        textBuffer += segment;
      }
    }
    if (textBuffer) {
      tokens.push({ type: 'text', value: textBuffer });
    }
    return tokens;
  }

  const tokens: ChatToken[] = [];
  let lastIdx = 0;
  for (const match of text.matchAll(EMOJI_TOKEN_FALLBACK_RE)) {
    const idx = match.index ?? 0;
    if (idx > lastIdx) {
      tokens.push({ type: 'text', value: text.slice(lastIdx, idx) });
    }
    tokens.push({ type: 'emoji', value: match[0] });
    lastIdx = idx + match[0].length;
  }
  if (lastIdx < text.length) {
    tokens.push({ type: 'text', value: text.slice(lastIdx) });
  }
  return tokens;
}

export function isEmojiOnlyMessage(text: string): { emojiOnly: boolean; emojis: string[] } {
  const tokens = tokenizeChatText(text.trim());
  if (tokens.length === 0) return { emojiOnly: false, emojis: [] };
  const emojis: string[] = [];
  for (const token of tokens) {
    if (token.type === 'emoji') {
      emojis.push(token.value);
    } else if (token.value.trim().length > 0) {
      return { emojiOnly: false, emojis: [] };
    }
  }
  if (emojis.length >= 1 && emojis.length <= 3) {
    return { emojiOnly: true, emojis };
  }
  return { emojiOnly: false, emojis: [] };
}

export const SESSAO_EMOJI_GROUPS: Array<{
  label: string;
  emojis: string[];
}> = [
  {
    label: 'Carinho & Beijos',
    emojis: ['😘', '😍', '🥰', '❤️', '💋', '🫶', '💔', '🥹'],
  },
  {
    label: 'Risadas & Emoções',
    emojis: ['😂', '🤣', '😭', '🥺', '😱', '🤯', '😡', '💀'],
  },
  {
    label: 'Cinema & Energia',
    emojis: ['🔥', '🍿', '🎬', '👏', '🥳', '🎉', '✨', '👀'],
  },
  {
    label: 'Expressões & Gestos',
    emojis: ['😎', '😉', '🤔', '😴', '🥶', '🥵', '👍', '🙌'],
  },
];

interface AnimatedEmojiProps {
  emoji: string;
  size?: 'inline' | 'jumbo' | 'picker';
  className?: string;
}

export const AnimatedEmoji: React.FC<AnimatedEmojiProps> = ({
  emoji,
  size = 'inline',
  className = '',
}) => {
  const [burstCount, setBurstCount] = useState(0);
  const spec = useMemo(() => resolveEmojiAnimation(emoji), [emoji]);
  const showParticles = size !== 'picker' && spec.particles !== 'none';

  const sizeClass =
    size === 'jumbo'
      ? 'text-[40px] sm:text-[44px] leading-none mx-1'
      : size === 'picker'
      ? 'text-[22px] leading-none'
      : 'text-[1.3em] leading-none mx-[2px] align-[-0.18em]';

  return (
    <span
      role="img"
      aria-label={emoji}
      data-emoji-anim={spec.kind}
      onClick={(ev) => {
        if (size === 'picker') return;
        ev.stopPropagation();
        setBurstCount((c) => c + 1);
      }}
      className={`relative inline-flex select-none items-center justify-center ${
        size !== 'picker' ? 'cursor-pointer' : ''
      } ${sizeClass} ${className}`}
    >
      <span
        key={burstCount > 0 ? `burst-${burstCount}` : 'idle'}
        style={{
          animation:
            burstCount > 0
              ? `lf-emoji-burst 380ms cubic-bezier(0.22, 1, 0.36, 1) 1, ${spec.animationStyle}`
              : spec.animationStyle,
          transformOrigin: spec.kind === 'wave' ? '72% 78%' : '50% 55%',
          willChange: 'transform',
        }}
        className="inline-block"
      >
        {emoji}
      </span>

      {showParticles && spec.particles === 'hearts' && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-visible"
        >
          <svg
            viewBox="0 0 16 16"
            className={`absolute ${
              size === 'jumbo' ? '-right-1 top-0 h-4 w-4' : '-right-1.5 -top-1 h-2.5 w-2.5'
            } text-[#FF385C]`}
            style={{ animation: 'lf-particle-kiss-heart 2.2s ease-out infinite' }}
            fill="currentColor"
          >
            <path d="M8 14s-5.5-3.6-5.5-7.4C2.5 4.4 4.2 3 6.1 3c1.1 0 1.9.6 1.9 1.3C8 3.6 8.8 3 9.9 3 11.8 3 13.5 4.4 13.5 6.6 13.5 10.4 8 14 8 14z" />
          </svg>
          {size === 'jumbo' && (
            <svg
              viewBox="0 0 16 16"
              className="absolute -right-2 top-2 h-3 w-3 text-[#FF7A99]"
              style={{ animation: 'lf-particle-kiss-heart-alt 2.2s ease-out 0.45s infinite' }}
              fill="currentColor"
            >
              <path d="M8 14s-5.5-3.6-5.5-7.4C2.5 4.4 4.2 3 6.1 3c1.1 0 1.9.6 1.9 1.3C8 3.6 8.8 3 9.9 3 11.8 3 13.5 4.4 13.5 6.6 13.5 10.4 8 14 8 14z" />
            </svg>
          )}
        </span>
      )}

      {showParticles && spec.particles === 'tears_laugh' && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-visible"
        >
          <span
            className={`absolute left-0 top-1/3 rounded-full bg-[#4CC9F0] ${
              size === 'jumbo' ? 'h-2 w-1.5' : 'h-1.5 w-1'
            }`}
            style={{ animation: 'lf-particle-laugh-tear-l 1.9s ease-out infinite' }}
          />
          <span
            className={`absolute right-0 top-1/3 rounded-full bg-[#4CC9F0] ${
              size === 'jumbo' ? 'h-2 w-1.5' : 'h-1.5 w-1'
            }`}
            style={{ animation: 'lf-particle-laugh-tear-r 1.9s ease-out infinite' }}
          />
        </span>
      )}

      {showParticles && spec.particles === 'tears_cry' && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-visible"
        >
          <span
            className={`absolute left-[22%] top-[52%] rounded-full bg-[#60D3FF] ${
              size === 'jumbo' ? 'h-2.5 w-1.5' : 'h-1.5 w-1'
            }`}
            style={{ animation: 'lf-particle-cry-tear 1.6s ease-in infinite' }}
          />
          <span
            className={`absolute right-[22%] top-[52%] rounded-full bg-[#60D3FF] ${
              size === 'jumbo' ? 'h-2.5 w-1.5' : 'h-1.5 w-1'
            }`}
            style={{ animation: 'lf-particle-cry-tear 1.6s ease-in 0.5s infinite' }}
          />
        </span>
      )}

      {showParticles && spec.particles === 'embers' && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-visible"
        >
          <span
            className={`absolute left-1/3 top-0 rounded-full bg-[#FF9E00] ${
              size === 'jumbo' ? 'h-1.5 w-1.5' : 'h-1 w-1'
            }`}
            style={{ animation: 'lf-particle-ember 1.5s ease-out infinite' }}
          />
          {size === 'jumbo' && (
            <span
              className="absolute right-1/4 top-1 h-1.5 w-1.5 rounded-full bg-[#FF5400]"
              style={{ animation: 'lf-particle-ember 1.5s ease-out 0.6s infinite' }}
            />
          )}
        </span>
      )}

      {showParticles && spec.particles === 'confetti' && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-visible"
        >
          <span
            className={`absolute left-1 top-0 rounded-[1px] bg-[#FFD166] ${
              size === 'jumbo' ? 'h-2 w-1.5' : 'h-1.5 w-1'
            }`}
            style={
              {
                '--tx': '-10px',
                '--tx2': '-16px',
                animation: 'lf-particle-confetti 2.0s ease-out infinite',
              } as React.CSSProperties
            }
          />
          <span
            className={`absolute right-1 top-0 rounded-[1px] bg-[#06D6A0] ${
              size === 'jumbo' ? 'h-2 w-1.5' : 'h-1.5 w-1'
            }`}
            style={
              {
                '--tx': '10px',
                '--tx2': '16px',
                animation: 'lf-particle-confetti 2.0s ease-out 0.25s infinite',
              } as React.CSSProperties
            }
          />
          {size === 'jumbo' && (
            <span
              className="absolute left-1/2 -top-1 h-2 w-1.5 rounded-[1px] bg-[#FF4D6D]"
              style={
                {
                  '--tx': '2px',
                  '--tx2': '6px',
                  animation: 'lf-particle-confetti 2.0s ease-out 0.55s infinite',
                } as React.CSSProperties
              }
            />
          )}
        </span>
      )}

      {showParticles && spec.particles === 'zzz' && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-1.5 -top-1 font-bold text-[#A5B4FC]"
          style={{
            fontSize: size === 'jumbo' ? '13px' : '8px',
            animation: 'lf-particle-zzz 2.8s ease-out infinite',
          }}
        >
          Z
        </span>
      )}

      {showParticles && spec.particles === 'sparkles' && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-visible"
        >
          <svg
            viewBox="0 0 12 12"
            className={`absolute ${
              size === 'jumbo' ? '-right-1.5 -top-1 h-3.5 w-3.5' : '-right-1 -top-1 h-2.5 w-2.5'
            } text-[#FFE066]`}
            style={{ animation: 'lf-particle-float-up 2.0s ease-out infinite' }}
            fill="currentColor"
          >
            <path d="M6 0L7.4 4.6L12 6L7.4 7.4L6 12L4.6 7.4L0 6L4.6 4.6Z" />
          </svg>
        </span>
      )}
    </span>
  );
};
